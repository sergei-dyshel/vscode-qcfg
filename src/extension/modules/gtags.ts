import { exists } from "@sergei-dyshel/node/filesystem";
import { InstanceLogger, ModuleLogger } from "@sergei-dyshel/node/logging";
import { assert, assertNotNull } from "@sergei-dyshel/typescript/error";
import {
  buildAbbrevPattern,
  buildFuzzyPattern,
  parseNumber,
  splitWithRemainder,
} from "@sergei-dyshel/typescript/string";
import { Commands, getActiveTextEditor } from "@sergei-dyshel/vscode";
import {
  spawn,
  type ChildProcess,
  type SpawnOptions,
} from "node:child_process";
import { basename, dirname, join, relative } from "node:path";
import { createInterface, type ReadLine } from "node:readline";
import * as shellQuote from "shell-quote";
import type {
  CancellationToken,
  ExtensionContext,
  HoverProvider,
  QuickPick,
  QuickPickItem,
  TextDocument,
  WorkspaceSymbolProvider,
} from "vscode";
import {
  commands,
  Hover,
  languages,
  Location,
  Position,
  SymbolInformation,
  SymbolKind,
  Uri,
  window,
  workspace,
} from "vscode";
import { Config } from "../../library/config";
import { baseCommandsMetadata } from "../common";
import { getConfiguration } from "../utils/configuration";
import { PromiseQueue } from "./async";
import { ConfigSectionWatcher } from "./configWatcher";
import { handleAsyncStd, handleErrors } from "./exception";
import { openTagLocation } from "./fileUtils";
import { wrapWithHistoryUpdate } from "./history";
import { isAnyLangClientRunning } from "./langClient";
import { Modules } from "./module";
import * as saveAll from "./saveAll";
import * as subprocess from "./subprocess";
import { runTaskAndGetLocations } from "./tasks";

const GTAGS_CHECK = "gtags check";

const moduleLogger = new ModuleLogger({ name: "gtags" });

async function findGtagsDir(dir: string) {
  for (;;) {
    if (await exists(join(dir, "GTAGS"))) {
      return dir;
    }
    if (dir === "/") {
      return undefined;
    }
    dir = dirname(dir);
  }
}

async function onSaveAll(docs: saveAll.DocumentsInFolder) {
  const gtagsDir = await findGtagsDir(docs.folder.uri.fsPath);
  if (!gtagsDir) {
    moduleLogger.debug(`No GTAGS in ${docs.folder.name}`);
    return;
  }
  moduleLogger.debug(`Found GTAGS in ${gtagsDir}`);

  const docPaths = docs.documents.map((doc) =>
    relative(gtagsDir, doc.uri.fsPath),
  );
  const docPathsStr = shellQuote.quote(docPaths);

  moduleLogger.debug(`Gtags on ${docPathsStr} in "${docs.folder.name}"`);
  const cmd = "gtags-update.sh " + docPathsStr;
  try {
    await subprocess.executeSubprocess(cmd, { cwd: gtagsDir });
  } catch (err: unknown) {
    moduleLogger.error(`gtags update failed: ${err}`);
  }
}

async function updateDB() {
  for (const folder of workspace.workspaceFolders ?? []) {
    const path = folder.uri.fsPath;
    const gtagsDir = await findGtagsDir(path);

    if (!gtagsDir) continue;
    try {
      const res = await subprocess.executeSubprocess("q-gtags -c", {
        cwd: gtagsDir,
        allowedCodes: [0, 2],
        statusBarMessage: GTAGS_CHECK,
      });
      if (res.code === 2)
        await window.showInformationMessage("gtags db regenerated");
    } catch (err: unknown) {
      await window.showErrorMessage(
        `gtags db check failed: ${(err as Error).message}`,
      );
    }
  }
}

namespace WorkspaceGtags {
  const LIMIT = 1000;
  let quickPick: QuickPick<Item> | undefined;
  let searchProcess: ChildProcess | undefined;
  let reader: ReadLine;
  let gtagsDir: string;
  let searchResults: Item[];
  let searchedQuery: string;
  let currentQeury: string;
  let currentItems: Item[];
  let limitReached = false;
  const logger = new ModuleLogger({ name: "workspace", parent: moduleLogger });
  let regexp: RegExp;

  export async function run() {
    const editor = getActiveTextEditor();
    const dir = await findGtagsDir(editor.document.fileName);
    assertNotNull(dir);
    gtagsDir = dir;
    quickPick = window.createQuickPick();
    quickPick.onDidHide(handleErrors(onHide));
    quickPick.onDidAccept(handleErrors(abortSearch));
    quickPick.onDidChangeValue(handleErrors(onNewQuery));
    quickPick.onDidAccept(handleErrors(onDidAccept));
    quickPick.show();
    onNewQuery("");
  }

  function onHide() {
    abortSearch();
    quickPick!.dispose();
    quickPick = undefined;
  }

  function updateItems() {
    quickPick!.items = currentItems;
  }

  function onDidAccept() {
    const selected = quickPick!.selectedItems[0];
    const absPath = join(gtagsDir, selected.file);
    handleAsyncStd(
      openTagLocation(absPath, {
        line: selected.line,
        tag: selected.name,
      }),
    );
    abortSearch();
    quickPick!.dispose();
    quickPick = undefined;
  }

  function onNewQuery(query: string) {
    logger.debug(`New query: "${query}"`);
    currentQeury = query;
    regexp = new RegExp(buildFuzzyPattern(query), "i");
    if (query.startsWith(searchedQuery) && !limitReached) {
      currentItems = searchResults.filter((item) => regexp.test(item.label));
      logger.debug(
        `Reused results from previous query "${searchedQuery}", filtered ${currentItems.length} out of ${searchResults.length} items`,
      );
      updateItems();
      return;
    }
    abortSearch();
    startSearch(query);
  }

  function abortSearch() {
    if (searchProcess) {
      logger.debug("Aborting search");
      reader.close();
      searchProcess.stdout!.destroy();
      searchProcess.kill();
    }
    searchProcess = undefined;
    searchResults = [];
  }

  interface Item extends QuickPickItem, TagInfo {}

  function startSearch(query: string) {
    searchedQuery = query;
    searchResults = [];
    currentItems = [];
    limitReached = false;
    const spawnOptions: SpawnOptions = { cwd: gtagsDir };
    const pattern = buildFuzzyPattern(query);
    logger.debug(`Searching pattern "${pattern}"`);
    searchProcess = spawn(
      "global",
      ["-i", "-n", "-x", "-d", pattern + ".*"],
      spawnOptions,
    );
    reader = createInterface(searchProcess.stdout!);
    reader.on("line", onLine);
    reader.on("close", () => {
      logger.debug(
        `Search yielded ${searchResults.length} results, ${currentItems.length} results are filtered`,
      );
      if (searchResults.length === 0) updateItems();
    });
    searchProcess.on("exit", (code, signal) => {
      logger.debug(`Search process exited with code ${code} signal ${signal}`);
      if (!!code || (signal && signal !== "SIGTERM" && signal !== "SIGPIPE")) {
        handleAsyncStd(
          window.showErrorMessage(
            `gtags (pattern: ${pattern} exited with code ${code} signal ${signal}`,
          ),
        );
      }
    });
  }

  function onLine(line: string) {
    if (searchResults.length === LIMIT) {
      logger.debug(`Reached limit of ${LIMIT}`);
      abortSearch();
      if (currentQeury === searchedQuery) {
        limitReached = true;
      } else {
        logger.debug(`Restarting search with new query ${currentQeury}`);
        startSearch(currentQeury);
      }
      return;
    }
    const item = parse(line);
    searchResults.push(item);
    if (currentQeury === searchedQuery || regexp.test(item.label)) {
      currentItems.push(item);
      updateItems();
    }
  }

  function parse(line: string): Item {
    const tag = parseLine(line);
    return {
      label: tag.name,
      description: `${basename(tag.file)}   ${tag.line}  ${tag.text}`,
      ...tag,
    };
  }
}

interface TagInfo {
  name: string;
  line: number;
  file: string;
  text: string;
}

function tagToLocation(tag: TagInfo, gtagsDir: string): Location {
  return new Location(
    Uri.file(join(gtagsDir, tag.file)),
    new Position(tag.line - 1, 0),
  );
}

function parseLine(line: string): TagInfo {
  const parts = splitWithRemainder(line, /\s+/, 3);
  assert(parts.length === 4, `Cat not parse gtags line: ${line}`);
  return {
    name: parts[0],
    line: parseNumber(parts[1]),
    file: parts[2],
    text: parts[3],
  };
}

function tag2Symbol(tag: TagInfo, gtagsDir: string): SymbolInformation {
  const fullpath = Uri.file(join(gtagsDir, tag.file));
  const location = new Position(tag.line, 0);
  return new SymbolInformation(
    tag.name,
    SymbolKind.Variable,
    "",
    new Location(fullpath, location),
  );
}

const gtagsGlobalSymbolsProvider: WorkspaceSymbolProvider = {
  async provideWorkspaceSymbols(query: string, token: CancellationToken) {
    const editor = getActiveTextEditor();
    if (!getConfiguration().get("qcfg.gtags.workspaceSymbols")) {
      return;
    }

    const gtagsDir = await findGtagsDir(editor.document.fileName);
    assertNotNull(gtagsDir);
    const tags = await searchGtags(
      "globalSymbols",
      query,
      buildAbbrevPattern(query),
      gtagsDir,
      token,
    );
    return tags.map((tag) => tag2Symbol(tag, gtagsDir));
  },
};

async function searchGtags(
  source: string,
  query: string,
  regex: string,
  gtagsDir: string,
  token: CancellationToken,
): Promise<TagInfo[]> {
  const proc = new subprocess.Subprocess(
    `global -d -x -n "${regex}.*" | head -n100`,
    { cwd: gtagsDir, maxBuffer: 1 * 1024 * 1024 },
  );
  const logger = new InstanceLogger(`${source}/${query})`, {
    parent: moduleLogger,
  });
  logger.debug("Started");
  token.onCancellationRequested(() => {
    logger.debug("Cancelled");
    proc.kill();
  });
  const result = await proc.wait();
  if (token.isCancellationRequested) return [];
  const lines = result.stdout.split("\n");
  const tags = lines.filter((line) => line !== "").map(parseLine);
  logger.debug(`Returned ${lines.length} results`);
  return tags;
}

async function searchDefinition(
  query: string,
  gtagsDir: string,
): Promise<TagInfo[]> {
  const result = await subprocess.executeSubprocess(
    ["global", "-d", "-x", "-n", query],
    { cwd: gtagsDir },
  );
  const lines = result.stdout.split("\n");
  return lines.filter((line) => line !== "").map(parseLine);
}

async function openDefinition() {
  const editor = getActiveTextEditor();
  const gtagsDir = await findGtagsDir(editor.document.fileName);
  assertNotNull(gtagsDir, "GTAGS not found");
  assert(editor.selection.isEmpty, "Selection is not empty");
  const wordRange = editor.document.getWordRangeAtPosition(
    editor.selection.active,
  );
  const range = wordRange;
  assertNotNull(range, "Not on word");
  const word = editor.document.getText(range);
  const tags = await searchDefinition(word, gtagsDir);
  assert(tags.length > 0, `No definitions found for ${word}`);
  if (tags.length === 1) {
    const tag = tags[0];
    await openTagLocation(join(gtagsDir, tag.file), {
      line: tag.line,
      tag: tag.name,
    });
    return;
  }
  const locations = tags.map((tag) => tagToLocation(tag, gtagsDir));
  await commands.executeCommand(
    "editor.action.showReferences",
    editor.document.uri,
    editor.selection.active,
    locations,
  );
}

export async function getGtagsDefinitionsInWorkspace() {
  const params: Config.Tasks.ProcessTaskParams = {
    // eslint-disable-next-line no-template-curly-in-string
    command: "global -d -x -n ${cursorWord}",
    type: Config.Tasks.TaskType.PROCESS,
    // eslint-disable-next-line no-template-curly-in-string
    parseOutput: {
      format: Config.Tasks.LocationFormat.GTAGS,
      // eslint-disable-next-line no-template-curly-in-string
      tag: "\\b${cursorWord}\\b",
    },
    flags: [Config.Tasks.Flag.FOLDER],
    when: { fileExists: "GTAGS" },
  };
  return runTaskAndGetLocations("gtags_def", params, { folder: "all" });
}

const gtagsHoverEnabled = new ConfigSectionWatcher("qcfg.gtags.hover");

class GtagsHoverProvider implements HoverProvider {
  provideHover = handleErrors(this.provideHoverImpl.bind(this));

  // eslint-disable-next-line class-methods-use-this
  private async provideHoverImpl(
    document: TextDocument,
    position: Position,
    token: CancellationToken,
  ): Promise<Hover | undefined> {
    if (!gtagsHoverEnabled.value) return;

    switch (document.languageId) {
      case "cpp":
      case "c":
        if (isAnyLangClientRunning()) return;
        break;
      case "typescript":
      case "lua":
        return;
    }
    if (document.fileName.startsWith("extension-output")) return;
    const gtagsDir = await findGtagsDir(document.fileName);
    if (!gtagsDir) return;
    const range = document.getWordRangeAtPosition(position);
    if (!range) return;
    const tag = document.getText(range);
    const tags = await searchGtags("hover", tag, tag, gtagsDir, token);
    if (tags.length === 0 || tags.length > 1) return;
    return new Hover({
      language: document.languageId,
      value: tags[0].text,
    });
  }
}

@Commands.Global({ ...baseCommandsMetadata, nameInfix: "gtags" })
// eslint-disable-next-line @typescript-eslint/no-extraneous-class
export class GtagsCommands {
  @Commands.GlobalCommand({
    title: "Open gtags definition (current folder and up)",
  })
  static async definition() {
    return openDefinition();
  }

  @Commands.GlobalCommand({
    title: "Show gtags for entire workspace",
    keybinding: "cmd+u",
  })
  static async workspace() {
    return wrapWithHistoryUpdate(WorkspaceGtags.run)();
  }
}

function activate(context: ExtensionContext) {
  const queue = new PromiseQueue("gtags");
  handleAsyncStd(queue.add(updateDB, GTAGS_CHECK));
  setInterval(() => {
    handleAsyncStd(queue.add(updateDB, GTAGS_CHECK));
  }, 30_000);
  context.subscriptions.push(
    saveAll.onEvent(queue.queued(onSaveAll, "save all")),
    languages.registerWorkspaceSymbolProvider(gtagsGlobalSymbolsProvider),
    gtagsHoverEnabled.register(),
    languages.registerHoverProvider("*", new GtagsHoverProvider()),
  );
}

Modules.register(activate);
