/**
 * @file Integration with mise tasks (https://mise.jdx.dev/tasks/).
 */

import { isErrnoException } from "@sergei-dyshel/node";
import { exists } from "@sergei-dyshel/node/filesystem";
import { ModuleLogger } from "@sergei-dyshel/node/logging";
import { AsyncCache } from "@sergei-dyshel/typescript";
import { filterNonNull, mapAsync } from "@sergei-dyshel/typescript/array";
import { split } from "@sergei-dyshel/typescript/string";
import { zod } from "@sergei-dyshel/typescript/zod";
import { Modules } from "@sergei-dyshel/vscode";
import {
  listen,
  reportAsyncErrors,
} from "@sergei-dyshel/vscode/error-handling";
import path, { basename, join } from "node:path";
import type {
  CancellationToken,
  ExtensionContext,
  FileCreateEvent,
  FileDeleteEvent,
  FileRenameEvent,
  ProviderResult,
  TaskProvider,
  TextDocument,
  TextDocumentChangeEvent,
  Uri,
  WorkspaceFolder,
} from "vscode";
import { ProcessExecution, Task, tasks, window, workspace } from "vscode";
import { configuration } from "../../library/configuration";
import { perfTimerifyMethod } from "@sergei-dyshel/node/performance";
import type { SubprocessOptions } from "./subprocess";
import { runSubprocessAndWait } from "./subprocess";

const config = configuration.mise;

const logger = new ModuleLogger({ name: "mise" });

const taskSchema = zod.object({
  name: zod.string(),
  description: zod.string(),
  hide: zod.boolean(),
  quiet: zod.boolean(),
  source: zod.string(),
});

const miseTasksSchema = zod.array(taskSchema);

type MiseTasks = zod.infer<typeof miseTasksSchema>;

class MiseTaskProvider implements TaskProvider {
  private readonly jsonCache: AsyncCache<string, MiseTasks>;

  constructor() {
    const cacheEnabled = config.cache.get();
    this.jsonCache = new AsyncCache(
      async (cwd) => this.parseMiseTasksJson(cwd),
      {
        timeoutMs: cacheEnabled ? undefined : 5000,
      },
    );
  }

  clearCache() {
    this.jsonCache.clear();
  }

  @perfTimerifyMethod
  async provideTasks(_token?: CancellationToken) {
    if (!workspace.workspaceFolders) return;
    const tasksByFolder = await mapAsync(
      workspace.workspaceFolders,
      async (folder) => this.getFolderTasks(folder),
    );
    const allTasks = tasksByFolder.flat();
    return allTasks;
  }

  @perfTimerifyMethod
  async dumpMiseTasks(cwd: string) {
    return await runMiseTasks(["ls", "--json"], { cwd });
  }

  @perfTimerifyMethod
  async parseMiseTasksJson(cwd: string) {
    logger.debug(`Scanning for tasks in ${cwd}`);
    const result = await this.dumpMiseTasks(cwd);
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
    const json = JSON.parse(result.stdout);
    const miseTasks = await miseTasksSchema.parseAsync(json);
    return miseTasks;
  }

  @perfTimerifyMethod
  async getFolderTasks(folder: WorkspaceFolder): Promise<Task[]> {
    const folderHasMisefile = await exists(
      path.join(folder.uri.fsPath, "mise.toml"),
    );
    if (!folderHasMisefile) return [];
    try {
      const miseTasks = await this.jsonCache.get(folder.uri.fsPath);
      return filterNonNull(
        Object.values(miseTasks).map((task) =>
          this.miseTaskToVsTask(task, folder),
        ),
      );
    } catch (err) {
      let errMsg = `Failed to get mise tasks in ${folder.name}: ${String(err)}`;
      if (isErrnoException(err) && err.code === "ENOENT") {
        errMsg = "Could not run mise, check command configuration.";
      }
      void window.showErrorMessage(errMsg);
      return [];
    }
  }

  /**
   * Convert a mise task into a task in the folder, unless it is hidden there.
   */
  miseTaskToVsTask(
    miseTask: zod.infer<typeof taskSchema>,
    folder: WorkspaceFolder,
  ): Task | undefined {
    if (miseTask.hide) return;

    let name = miseTask.name;
    if (name.startsWith("_")) return;

    // these are monorepo root task when resolved from package
    // only resolve them if we are in monorepo root

    // BUG: this is weak heuristic, the task can come from some include file
    if (
      name.startsWith("//:") &&
      miseTask.source !== join(folder.uri.fsPath, "mise.toml")
    )
      return;

    // "tasks ls" shows local task names in full monorepo format i.e. `//packages/<repo>:<task>`
    if (name.startsWith("//")) {
      const task = split(name, ":", 1 /* maxSplit */).at(1);
      if (task === undefined) return;
      name = task;
    }

    const cmd = [...getMiseCmd(), "tasks", "run", name];

    const task = new Task(
      { type: "mise", task: name },
      folder,
      name,
      "mise",
      new ProcessExecution(cmd[0], cmd.slice(1), { cwd: folder.uri.fsPath }),
    );

    task.detail =
      miseTask.description === "" ? undefined : miseTask.description;

    return task;
  }

  resolveTask(_task: Task, _token: CancellationToken): ProviderResult<Task> {
    throw new Error("Should not get here");
  }
}

function getMiseCmd(): string[] {
  const cmd = config.command.get();
  const fullCmd = typeof cmd === "string" ? [cmd] : cmd;
  return [...fullCmd];
}

function runMise(args: string[], options?: SubprocessOptions) {
  const fullCmd = getMiseCmd();
  fullCmd.push(...args);
  return runSubprocessAndWait(fullCmd, options);
}

function runMiseTasks(args: string[], options?: SubprocessOptions) {
  return runMise(["tasks", ...args], options);
}

let miseTaskProvider!: MiseTaskProvider;

function clearCacheIfNeeded(paths: ReadonlyArray<string | Uri>) {
  for (const path of paths) {
    const fsPath = typeof path === "string" ? path : path.fsPath;
    const base = basename(fsPath);
    if (!base.startsWith("mise.")) continue;
    logger.info(
      `File added/deleted/renamed/changed, rescanning tasks: ${fsPath}`,
    );
    miseTaskProvider.clearCache();
    reportAsyncErrors(miseTaskProvider.provideTasks());
  }
}

function activate(context: ExtensionContext) {
  miseTaskProvider = new MiseTaskProvider();
  context.subscriptions.push(
    tasks.registerTaskProvider("mise", miseTaskProvider),
    listen(
      workspace.onDidChangeTextDocument,
      (event: TextDocumentChangeEvent) => {
        if (!event.document.isDirty)
          clearCacheIfNeeded([event.document.fileName]);
      },
    ),
    listen(workspace.onDidRenameFiles, (event: FileRenameEvent) =>
      clearCacheIfNeeded(
        event.files.flatMap((file) => [file.oldUri, file.newUri] as const),
      ),
    ),
    listen(workspace.onDidDeleteFiles, (event: FileDeleteEvent) =>
      clearCacheIfNeeded(event.files),
    ),
    listen(workspace.onDidCreateFiles, (event: FileCreateEvent) =>
      clearCacheIfNeeded(event.files),
    ),
    listen(workspace.onDidSaveTextDocument, (document: TextDocument) =>
      clearCacheIfNeeded([document.fileName]),
    ),
    listen(workspace.onDidChangeWorkspaceFolders, () => {
      miseTaskProvider.clearCache();
      reportAsyncErrors(miseTaskProvider.provideTasks());
    }),
  );
}

Modules.register(activate);
