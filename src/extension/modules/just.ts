/**
 * @file Integration with just ([casey/just](https://github.com/casey/just))
 *   command runner..
 */

import { exists } from "@sergei-dyshel/node/filesystem";
import { ModuleLogger } from "@sergei-dyshel/node/logging";
import { AsyncCache } from "@sergei-dyshel/typescript";
import { filterNonNull, mapAsync } from "@sergei-dyshel/typescript/array";
import { zod } from "@sergei-dyshel/typescript/zod";
import { Modules } from "@sergei-dyshel/vscode";
import {
  listen,
  reportAsyncErrors,
} from "@sergei-dyshel/vscode/error-handling";
import path, { basename, extname } from "node:path";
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

const config = configuration.just;

const justfileNames = ["Justfile", "justfile", "JUSTFILE", ".justfile"];

const logger = new ModuleLogger({ name: "just" });

const parameterSchema = zod.object({
  kind: zod.enum(["singular", "star", "plus"]),
  name: zod.string(),
});

const recipeSchema = zod.object({
  doc: zod.string().nullable(),
  parameters: zod.array(parameterSchema),
  name: zod.string(),
});

const justSchema = zod.object({
  recipes: zod.record(zod.string(), recipeSchema),
});

type JustFile = zod.infer<typeof justSchema>;

class JustTaskProvider implements TaskProvider {
  private readonly jsonCache: AsyncCache<string, JustFile>;

  constructor() {
    const cacheEnabled = config.cache.get();
    this.jsonCache = new AsyncCache(async (cwd) => this.parseJustJson(cwd), {
      timeoutMs: cacheEnabled ? undefined : 5000,
    });
  }

  clearCache() {
    this.jsonCache.clear();
  }

  @perfTimerifyMethod
  async provideTasks(_token?: CancellationToken) {
    if (!workspace.workspaceFolders || !config.enable.get()) return;
    const tasksByFolder = await mapAsync(
      workspace.workspaceFolders,
      async (folder) => this.getFolderTasks(folder),
    );
    const allTasks = tasksByFolder.flat();
    return allTasks;
  }

  @perfTimerifyMethod
  async dumpJustJson(cwd: string) {
    return await runJust(["--dump-format", "json", "--dump"], { cwd });
  }

  @perfTimerifyMethod
  async parseJustJson(cwd: string) {
    logger.debug(`Scanning for tasks in ${cwd}`);
    const result = await this.dumpJustJson(cwd);
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
    const json = JSON.parse(result.stdout);
    const justFile = await justSchema.parseAsync(json);
    return justFile;
  }

  @perfTimerifyMethod
  async getFolderTasks(folder: WorkspaceFolder): Promise<Task[]> {
    const folderHasJustfile = (
      await mapAsync(justfileNames, async (file) =>
        exists(path.join(folder.uri.fsPath, file)),
      )
    ).some(Boolean);
    if (!folderHasJustfile) return [];
    try {
      const justFile = await this.jsonCache.get(folder.uri.fsPath);
      return filterNonNull(
        Object.values(justFile.recipes).map((recipe) =>
          this.recipeToTask(recipe, folder),
        ),
      );
    } catch (err) {
      void window.showErrorMessage(
        `Failed to get Just tasks in ${folder.name}: ${String(err)}`,
      );
      return [];
    }
  }

  /**
   * Convert a public recipe that needs no arguments into a task in the folder.
   */
  recipeToTask(
    recipe: zod.infer<typeof recipeSchema>,
    folder: WorkspaceFolder,
  ): Task | undefined {
    // only running parameter-less recipes or recipes with single star parameter
    if (
      recipe.parameters.length > 0 &&
      (recipe.parameters.length > 1 || recipe.parameters[0].kind !== "star")
    )
      return;

    if (recipe.name.startsWith("_")) return;

    let cmd = [...getJustCmd(), recipe.name];

    if (config.runWithNpx.get()) {
      cmd = ["npx", ...cmd];
    }

    const task = new Task(
      { type: "just", recipe: recipe.name },
      folder,
      recipe.name,
      "just",
      new ProcessExecution(cmd[0], cmd.slice(1), { cwd: folder.uri.fsPath }),
    );
    task.detail = recipe.doc ?? undefined;

    return task;
  }

  resolveTask(_task: Task, _token: CancellationToken): ProviderResult<Task> {
    throw new Error("Should not get here");
  }
}

function getJustCmd(): string[] {
  const cmd = config.command.get();
  const fullCmd = typeof cmd === "string" ? [cmd] : cmd;
  return [...fullCmd];
}

function runJust(args: string[], options?: SubprocessOptions) {
  const fullCmd = getJustCmd();
  fullCmd.push(...args);
  return runSubprocessAndWait(fullCmd, options);
}

let justTaskProvider!: JustTaskProvider;

function clearCacheIfNeeded(paths: ReadonlyArray<string | Uri>) {
  for (const path of paths) {
    const fsPath = typeof path === "string" ? path : path.fsPath;
    const base = basename(fsPath);
    if (!justfileNames.includes(base) && extname(base) !== ".just") continue;
    logger.info(
      `File added/deleted/renamed/changed, rescanning tasks: ${fsPath}`,
    );
    justTaskProvider.clearCache();
    reportAsyncErrors(justTaskProvider.provideTasks());
  }
}

function activate(context: ExtensionContext) {
  justTaskProvider = new JustTaskProvider();
  context.subscriptions.push(
    tasks.registerTaskProvider("just", justTaskProvider),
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
      justTaskProvider.clearCache();
      reportAsyncErrors(justTaskProvider.provideTasks());
    }),
  );
}

Modules.register(activate);
