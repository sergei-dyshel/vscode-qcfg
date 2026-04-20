import { InstanceLogger, ModuleLogger } from "@sergei-dyshel/node/logging";
import { str } from "@sergei-dyshel/typescript";
import { arrayUniq, diffArrays } from "@sergei-dyshel/typescript/array";
import { assert, assertNotNull, check } from "@sergei-dyshel/typescript/error";
import {
  Commands,
  getActiveTextEditor,
  locationCompare,
  locationEquals,
  PersistentStringQuickPick,
  URI,
} from "@sergei-dyshel/vscode";
import { realpathSync } from "node:fs";
import type { ExtensionContext, Position, Range, TextDocument } from "vscode";
import { commands, extensions, languages, Location, Uri, window } from "vscode";
import * as client from "vscode-languageclient";
import { baseCommandsMetadata } from "../common";
import {
  Ccls,
  CclsCallHierarchyProvider,
  CclsTypeHierarchyProvider,
} from "../utils/ccls";
import type { Clangd } from "../utils/clangd";
import { ClangdTypeHierarchyProvider } from "../utils/clangd";
import { getConfiguration } from "../utils/configuration";
import { ConditionalResource } from "../utils/disposable";
import {
  c2pConverter,
  c2pTextDocument,
  c2pTextDocumentPosition,
  p2cAnyLocations,
  p2cConverter,
} from "../utils/langClientConv";
import { mapAsync } from "./async";
import { touchDocument } from "./editing";
import type { LocationGroup } from "./locationTree";
import { setPanelLocationGroups } from "./locationTree";
import { Modules } from "./module";
import { searchWithCommand } from "./search";
import { executeSubprocess } from "./subprocess";
import { currentWorkspaceFolder } from "./utils";

export function isAnyLangClientRunning(): boolean {
  return ALL_CLIENTS.map((wrapper) => wrapper.isClientRunning).some(Boolean);
}

export async function refreshOrRestartLangClients() {
  return mapAsync(ALL_CLIENTS, async (wrapper) => wrapper.refreshOrRestart());
}

export function sendDidSaveToLangClients(document: TextDocument) {
  for (const wrapper of ALL_CLIENTS) wrapper.sendDidSave(document);
}

interface LanguageClientAPI {
  languageClient: () => client.LanguageClient;
  isRunning: () => boolean;
}

const logger = new ModuleLogger({ name: "langClient" });

abstract class LanguageClientWrapper {
  private readonly logger: InstanceLogger;

  constructor(
    public name: string,
    readonly extentsionId: string,
  ) {
    this.logger = new InstanceLogger(name, { parent: logger });
  }

  protected get extension() {
    return extensions.getExtension<LanguageClientAPI>(this.extentsionId);
  }

  protected get isExtensionActive() {
    return this.extension?.isActive;
  }

  get isClientRunning() {
    const extension = this.extension;
    if (!extension) return false;
    if (!extension.isActive) return false;
    const exports = extension.exports;
    return exports.isRunning();
  }

  get client(): client.LanguageClient | undefined {
    const extension = this.extension;
    if (!extension) return undefined;
    if (!extension.isActive) return undefined;
    const exports = extension.exports;
    if (!exports.isRunning()) return undefined;
    return exports.languageClient();
  }

  sendDidSave(document: TextDocument) {
    if (!this.client) return;
    const params: client.DidSaveTextDocumentParams = {
      textDocument: {
        uri: c2pConverter.asUri(document.uri),
        // eslint-disable-next-line unicorn/no-null
        version: null,
      },
    };

    this.client.sendNotification(
      client.DidSaveTextDocumentNotification.method,
      params,
    );
    this.logger.debug(str`Sent didSave ${document}`);
  }

  async getReferences(
    uri: Uri,
    pos: Position,
    extra?: object,
  ): Promise<Location[]> {
    return (
      (await this.client?.sendRequest(client.ReferencesRequest.type, {
        context: {
          includeDeclaration: false,
        },
        ...c2pTextDocumentPosition(uri, pos),
        ...extra,
      })) ?? []
    ).map((loc) => p2cConverter.asLocation(loc));
  }

  async getDefinitions(uri: Uri, pos: Position): Promise<Location[]> {
    const rsp =
      (await this.client?.sendRequest(
        client.DefinitionRequest.type,
        c2pTextDocumentPosition(uri, pos),
      )) ?? [];
    return p2cAnyLocations(rsp);
  }

  async getDeclarations(uri: Uri, pos: Position): Promise<Location[]> {
    const rsp =
      (await this.client?.sendRequest(
        client.DeclarationRequest.type,
        c2pTextDocumentPosition(uri, pos),
      )) ?? [];
    return p2cAnyLocations(rsp);
  }

  async getImplementations(uri: Uri, pos: Position): Promise<Location[]> {
    const rsp =
      (await this.client?.sendRequest(
        client.ImplementationRequest.type,
        c2pTextDocumentPosition(uri, pos),
      )) ?? [];
    return p2cAnyLocations(rsp);
  }

  // XXX: currently unused
  async getDocumentSymbols(uri: Uri) {
    const rsp = await this.client?.sendRequest(
      client.DocumentSymbolRequest.type,
      {
        textDocument: c2pTextDocument(uri),
      },
    );
    if (!rsp) return;
    return rsp.map((sym) => {
      assert(
        "range" in sym,
        "Document symbol provider returned SymbolInformation",
      );
      return p2cConverter.asDocumentSymbol(sym);
    });
  }

  async restart() {
    if (this.isExtensionActive) return this.runRestartCmd();
    this.logger.info("Extension not active");
  }

  async refresh() {
    if (this.isClientRunning) return this.runRefreshCmd();
    this.logger.info("Language client not running");
  }

  async refreshOrRestart() {
    if (this.isClientRunning) return this.runRefreshCmd();
    if (this.isExtensionActive) return this.runRestartCmd();
  }

  async stop() {
    if (this.isClientRunning) return this.client!.stop();
  }

  async rebuildIndex() {
    await executeSubprocess(this.getClearCacheCmd(), {
      cwd: currentWorkspaceFolder()?.uri.fsPath,
    });
    await this.refresh();
  }

  protected abstract runRefreshCmd(): Promise<void>;

  protected abstract runRestartCmd(): Promise<void>;

  protected abstract getClearCacheCmd(): string[];
}

class CclsWrapper extends LanguageClientWrapper {
  constructor() {
    super("ccls", "ccls-project.ccls-qcfg");
  }

  // eslint-disable-next-line class-methods-use-this
  override async runRefreshCmd() {
    return commands.executeCommand("ccls.reload").then(() => {});
  }

  // eslint-disable-next-line class-methods-use-this
  override async runRestartCmd() {
    return commands.executeCommand("ccls.restart").then(() => {});
  }

  async searchAssignments(uri: Uri, position: Position) {
    return this.getReferences(uri, position, { role: Ccls.RefRole.ASSIGNMENT });
  }

  // eslint-disable-next-line class-methods-use-this
  protected override getClearCacheCmd() {
    return getConfiguration().get("qcfg.ccls.clearCacheCommand", [
      "rm",
      "-rf",
      ".ccls-cache",
    ]);
  }
}

class ClangdWrapper extends LanguageClientWrapper {
  constructor() {
    super("clangd", "llvm-vs-code-extensions.vscode-clangd-qcfg");
  }

  override async refreshOrRestart() {
    return this.restart();
  }

  protected override async runRefreshCmd() {
    const cmd = getConfiguration().get("qcfg.clangd.restartCommand");
    if (cmd.length > 0) {
      return executeSubprocess(cmd, {
        cwd: currentWorkspaceFolder()?.uri.fsPath,
      }).then(() => {});
    }
    return this.runRestartCmd();
  }

  // eslint-disable-next-line class-methods-use-this
  protected override async runRestartCmd() {
    return commands.executeCommand("clangd.restart").then(() => {});
  }

  // eslint-disable-next-line class-methods-use-this
  protected override getClearCacheCmd() {
    // no -rf - we want command to fail if directory not present
    return getConfiguration().get("qcfg.clangd.clearCacheCommand", [
      "rm",
      "-r",
      ".cache/clangd",
    ]);
  }

  async getAST(uri: Uri, range: Range) {
    return this.client?.sendRequest<Clangd.ASTNode>("textDocument/ast", {
      textDocument: c2pTextDocument(uri),
      range: c2pConverter.asRange(range),
    });
  }
}

export const cclsWrapper = new CclsWrapper();
export const clangdWrapper = new ClangdWrapper();

const ALL_CLIENTS = [cclsWrapper, clangdWrapper];

async function refreshLangClients() {
  return mapAsync(ALL_CLIENTS, async (wrapper) => wrapper.refresh());
}

async function restartLangClients() {
  return mapAsync(ALL_CLIENTS, async (wrapper) => wrapper.restart());
}

async function stopLangClients() {
  return mapAsync(ALL_CLIENTS, async (wrapper) => wrapper.stop());
}

async function compareOnType(
  name: string,
  getter: (
    wrapper: LanguageClientWrapper,
    uri: Uri,
    pos: Position,
  ) => Promise<Location[]>,
): Promise<LocationGroup[]> {
  const editor = getActiveTextEditor();
  const uri = editor.document.uri;
  const pos = editor.selection.active;

  const wrlocs: Location[][] = [];
  for (const wrapper of ALL_CLIENTS) {
    assertNotNull(wrapper.client, `${wrapper.name} not running`);

    const locs = await getter(wrapper, uri, pos);
    // some lang servers don't automatically resolve symlinks
    for (const loc of locs)
      loc.uri = Uri.file(realpathSync.native(loc.uri.fsPath));
    locs.sort(locationCompare);
    arrayUniq(locs, locationEquals);
    wrlocs.push(
      locs.filter(
        (loc) =>
          !(
            URI.equals(loc.uri, uri) &&
            loc.range.start.line === loc.range.end.line &&
            loc.range.start.line === pos.line
          ),
      ),
    );
  }

  const groups: LocationGroup[] = [];

  const [only0, only1, common] = diffArrays(
    wrlocs[0],
    wrlocs[1],
    locationEquals,
  );

  if (only0.length > 0) {
    groups.push([`${name} only in ${ALL_CLIENTS[0].name}`, only0]);
    // log.info(`${name} only in ${ALL_CLIENTS[0].name}:`);
    // for (const loc of only0)
    //   logger.info(
    //     `${loc.uri.fsPath}:${loc.range.start.line + 1}:${
    //       loc.range.start.character + 1
    //     }-${loc.range.end.line}:${loc.range.end.character + 1}`,
    //   );
  }

  if (only1.length > 0) {
    groups.push([`${name} only in ${ALL_CLIENTS[1].name}`, only1]);
    /*     logger.info(`${name} only in ${ALL_CLIENTS[1].name}:`);
    for (const loc of only1)
      logger.info(
        `${loc.uri.fsPath}:${loc.range.start.line + 1}:${
          loc.range.start.character + 1
        }-${loc.range.end.line + 1}:${loc.range.end.character + 1}`,
      );
     */
  }

  if (common.length > 0) {
    groups.push([`${name} in common`, common]);
  }

  return groups;
}

async function compareLangClients() {
  const groups: LocationGroup[] = [];

  groups.push(
    ...(await compareOnType("Definitions", async (wrapper, uri, pos) =>
      wrapper.getDefinitions(uri, pos),
    )),
    ...(await compareOnType("Declarations", async (wrapper, uri, pos) =>
      wrapper.getDeclarations(uri, pos),
    )),
    ...(await compareOnType("Implementations", async (wrapper, uri, pos) =>
      wrapper.getImplementations(uri, pos),
    )),
    ...(await compareOnType("References", async (wrapper, uri, pos) =>
      wrapper.getReferences(uri, pos),
    )),
  );

  await setPanelLocationGroups("Language client result diff", groups);
}

async function clangdShowAST() {
  const edit = getActiveTextEditor();
  const ast = await clangdWrapper.getAST(edit.document.uri, edit.selection);
  logger.info(
    JSON.stringify(
      ast,
      ["arcana", "kind", "role", "detail", "children"],
      "  " /* space*/,
    ),
  );
  console.log(ast);
}

async function cclsSearchSpecificRefs(uri: Uri, position: Position) {
  const BASE_TYPES = "base types";
  const qp = new PersistentStringQuickPick("cclsRefs", [
    BASE_TYPES,
    ...Ccls.allRefRoles,
  ]);
  qp.options.title = "Select types of references to search";
  qp.options.canSelectMany = true;
  const selected = await qp.selectMany();
  check(selected !== undefined, "Canceled ccls ref search");
  const base = selected.includes(BASE_TYPES);
  let role = 0;
  for (const roleStr of selected) {
    if (roleStr === BASE_TYPES) continue;
    role |= Ccls.refRoleFromString(roleStr);
  }
  return cclsWrapper.getReferences(uri, position, { base, role });
}

function activate(context: ExtensionContext) {
  context.subscriptions.push(
    new ConditionalResource(
      "ClangdTypeHierarchy",
      () =>
        languages.registerTypeHierarchyProvider(
          ["c", "cpp"],
          new ClangdTypeHierarchyProvider(() => clangdWrapper.client),
        ),
      {
        extensionId: clangdWrapper.extentsionId,
        configSection: "qcfg.clangd.typeHierarchy",
      },
    ),
    new ConditionalResource(
      "CclsTypeHierarchy",
      () =>
        languages.registerTypeHierarchyProvider(
          ["c", "cpp"],
          new CclsTypeHierarchyProvider(() => cclsWrapper.client),
        ),
      {
        extensionId: cclsWrapper.extentsionId,
        configSection: "qcfg.ccls.typeHierarchy",
      },
    ),
    new ConditionalResource(
      "CclsCallHierarchy",
      () =>
        languages.registerCallHierarchyProvider(
          ["c", "cpp"],
          new CclsCallHierarchyProvider(() => cclsWrapper.client),
        ),
      {
        extensionId: cclsWrapper.extentsionId,
        configSection: "qcfg.ccls.callHierarchy",
      },
    ),
  );
}

@Commands.Global({ ...baseCommandsMetadata, nameInfix: "langClient" })
// eslint-disable-next-line @typescript-eslint/no-extraneous-class
export class LangClientCommands {
  @Commands.GlobalCommand({ title: "Restart language clients" })
  static async restart() {
    return restartLangClients();
  }

  @Commands.GlobalCommand({ title: "Refresh language clients" })
  static async refresh() {
    return refreshLangClients();
  }

  @Commands.GlobalCommand({ title: "Refresh or restart language clients" })
  static async refreshOrRestart() {
    return refreshOrRestartLangClients();
  }

  @Commands.GlobalCommand({ title: "Stop language clients" })
  static async stop() {
    return stopLangClients();
  }

  @Commands.GlobalCommand({
    title: "Compare language clients on current symbol",
  })
  static async compare() {
    return compareLangClients();
  }

  @Commands.GlobalCommand({ title: "Rebuild index for language clients" })
  static rebuildIndex() {
    return mapAsync(ALL_CLIENTS, async (wrapper) =>
      wrapper.rebuildIndex(),
    ).then(() => {});
  }

  @Commands.GlobalCommand({
    title: "C/C++ language servers - reindex visible files",
  })
  static async reindexVisibleFiles() {
    const visibleDocuments = new Map(
      window.visibleTextEditors.map((editor) => [editor.document, editor]),
    );
    await mapAsync(
      [...visibleDocuments.entries()],
      async ([document, editor]) => {
        await touchDocument(editor);
        await document.save();
      },
    );
  }
}

@Commands.Global({ ...baseCommandsMetadata, nameInfix: "clangd" })
// eslint-disable-next-line @typescript-eslint/no-extraneous-class
export class ClangdCommands {
  @Commands.GlobalCommand({ title: "Clangd - dump AST" })
  static async dumpAST() {
    return clangdShowAST();
  }

  @Commands.GlobalCommand({ title: "Refresh clangd" })
  static refresh() {
    return clangdWrapper.refresh();
  }
}

@Commands.Global({ ...baseCommandsMetadata, nameInfix: "ccls" })
// eslint-disable-next-line @typescript-eslint/no-extraneous-class
export class CclsCommands {
  @Commands.GlobalCommand({ title: "ccls - find assignments" })
  static async assignments() {
    return searchWithCommand(
      "Assignments",
      cclsWrapper.searchAssignments.bind(cclsWrapper),
    );
  }

  @Commands.GlobalCommand({ title: "ccls - find specific references" })
  static async specificRefs() {
    return searchWithCommand("Ccls specific refs", cclsSearchSpecificRefs);
  }
}

Modules.register(activate);
