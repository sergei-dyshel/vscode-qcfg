import * as vscode from "vscode";
import { Uri } from "vscode";
import { assertNotNull } from "@sergei-dyshel/typescript/error";
import { logger } from "../logging";
import * as fileUtils from "./fileUtils";
import { Modules } from "@sergei-dyshel/vscode";

const GRACE_PERIOD_MS = 200;

export interface DocumentsInFolder {
  folder: vscode.WorkspaceFolder;
  documents: vscode.TextDocument[];
}

const savedFiles = new Map<vscode.WorkspaceFolder, vscode.TextDocument[]>();

const emmiter = new vscode.EventEmitter<DocumentsInFolder>();

/**
 * Event that is emitted when multiple files are saved at once in the same
 * workspace folder (e.g. upon "Save all" command).
 *
 * In order to prevent early trigger for only partial set of saved files, we
 * accumulate all single file save events for {@link GRACE_PERIOD_MS} to prevent
 * early trigger with partial set of files.
 */
export const onEvent: vscode.Event<DocumentsInFolder> = emmiter.event;

function emit() {
  for (const [folder, documents] of savedFiles) {
    const docsInFolder: DocumentsInFolder = { folder, documents };
    emmiter.fire(docsInFolder);
  }
  savedFiles.clear();
}

function onDidSaveTextDocument(document: vscode.TextDocument) {
  const uri = document.uri;
  const realUri =
    uri.scheme === "file" ? Uri.file(fileUtils.realPathSync(uri.fsPath)) : uri;
  const wsFolder = vscode.workspace.getWorkspaceFolder(realUri);
  if (!wsFolder) {
    logger.debug(`Saved file ${realUri} is not in workspace`);
    return;
  }
  logger.debug(
    `onDidSaveTextDocument: ${vscode.workspace.asRelativePath(realUri, true)}`,
  );

  if (savedFiles.has(wsFolder)) {
    const docs = savedFiles.get(wsFolder);
    assertNotNull(docs);
    docs.push(document);
  } else savedFiles.set(wsFolder, [document]);
  setTimeout(emit, GRACE_PERIOD_MS);
}

function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push(
    vscode.workspace.onDidSaveTextDocument(onDidSaveTextDocument),
  );
}

Modules.register(activate);
