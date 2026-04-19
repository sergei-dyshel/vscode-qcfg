/* eslint-disable class-methods-use-this */
/**
 * @file Integration with just ([casey/just](https://github.com/casey/just))
 *   command runner..
 */

import { AsyncCache } from "@sergei-dyshel/typescript";
import { filterNonNull, mapAsync } from "@sergei-dyshel/typescript/array";
import { zod } from "@sergei-dyshel/typescript/zod";
import path, { basename, extname } from "node:path";
import {
  CancellationToken,
  ExtensionContext,
  FileCreateEvent,
  FileDeleteEvent,
  FileRenameEvent,
  ProcessExecution,
  ProviderResult,
  Task,
  TaskProvider,
  tasks,
  TextDocument,
  TextDocumentChangeEvent,
  Uri,
  window,
  workspace,
  WorkspaceFolder,
} from "vscode";
import { exists } from "@sergei-dyshel/node/filesystem";
import { ModuleLogger } from "@sergei-dyshel/node/logging";
import { perfTimerifyMethod } from "../../library/performance";
import { getConfiguration } from "../utils/configuration";
import { handleAsyncStd, listenWrapped } from "./exception";
import { Modules } from "./module";
import { runSubprocessAndWait, SubprocessOptions } from "./subprocess";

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
  private jsonCache: AsyncCache<string, JustFile>;

  constructor() {
    const cacheEnabled = getConfiguration().get("qcfg.just.cache");
    this.jsonCache = new AsyncCache(async (cwd) => this.parseJustJson(cwd), {
      timeoutMs: cacheEnabled ? undefined : 5000,
    });
  }

  clearCache() {
    this.jsonCache.clear();
  }

  @perfTimerifyMethod
  async provideTasks(_token?: CancellationToken) {
    if (!workspace.workspaceFolders) return;
    if (!getConfiguration().get("qcfg.just.enable")) return;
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
    )
      // eslint-disable-next-line unicorn/no-await-expression-member
      .some(Boolean);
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
        `Failed to get Just tasks in ${folder.name}: ${err}`,
      );
      return [];
    }
  }

  recipeToTask(
    recipe: zod.infer<typeof recipeSchema>,
    folder: WorkspaceFolder,
  ): Task | undefined {
    // only running parameter-less recipes or recipes with single star parameter
    if (recipe.parameters.length > 0) {
      if (recipe.parameters.length > 1) return;
      if (recipe.parameters[0].kind !== "star") return;
    }

    if (recipe.name.startsWith("_")) return;

    let cmd = [...getJustCmd(), recipe.name];

    if (getConfiguration().get("qcfg.just.runWithNpx")) {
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
  const configuration = getConfiguration();
  const cmd = configuration.get("qcfg.just.command");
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
    if (justfileNames.includes(base) || extname(base) === ".just") {
      logger.info(
        `File added/deleted/renamed/changed, rescanning tasks: ${fsPath}`,
      );
      justTaskProvider.clearCache();
      handleAsyncStd(justTaskProvider.provideTasks());
    }
  }
}

function activate(context: ExtensionContext) {
  justTaskProvider = new JustTaskProvider();
  context.subscriptions.push(
    tasks.registerTaskProvider("just", justTaskProvider),
    listenWrapped(
      workspace.onDidChangeTextDocument,
      (event: TextDocumentChangeEvent) => {
        if (!event.document.isDirty)
          clearCacheIfNeeded([event.document.fileName]);
      },
    ),
    listenWrapped(workspace.onDidRenameFiles, (event: FileRenameEvent) =>
      clearCacheIfNeeded(
        event.files.flatMap((file) => [file.oldUri, file.newUri] as const),
      ),
    ),
    listenWrapped(workspace.onDidDeleteFiles, (event: FileDeleteEvent) =>
      clearCacheIfNeeded(event.files),
    ),
    listenWrapped(workspace.onDidCreateFiles, (event: FileCreateEvent) =>
      clearCacheIfNeeded(event.files),
    ),
    listenWrapped(workspace.onDidSaveTextDocument, (document: TextDocument) =>
      clearCacheIfNeeded([document.fileName]),
    ),
    listenWrapped(workspace.onDidChangeWorkspaceFolders, () => {
      justTaskProvider.clearCache();
      handleAsyncStd(justTaskProvider.provideTasks());
    }),
  );
}

Modules.register(activate);
