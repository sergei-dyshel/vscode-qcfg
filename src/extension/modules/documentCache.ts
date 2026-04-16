import { Dictionary } from "@buzz-dee/typescript-collections";
import type { ExtensionContext, TextDocument, Uri } from "vscode";
import { workspace } from "vscode";
import { logger } from "../../library/logging";
import { str } from "@sergei-dyshel/typescript";
import { listenWrapped } from "./exception";
import { Modules } from "./module";

export function registerDocumentUriDict<V>(dict: Dictionary<Uri, V>) {
  uriDicts.push(dict as Dictionary<Uri, unknown>);
}

// Private

const openDocuments = new Dictionary<Uri, TextDocument>();

const uriDicts: Array<Dictionary<Uri, unknown>> = [];

function filterUri(uri: Uri) {
  const SCHEMES = ["git", "gitfs", "output", "vscode"];
  return SCHEMES.includes(uri.scheme);
}

function onDidOpenTextDocument(document: TextDocument) {
  if (filterUri(document.uri)) return;
  logger.trace(str`Opened text document ${document}`);
  if (openDocuments.containsKey(document.uri)) {
    logger.warn(str`Opened duplicate text document ${document}`);
  }
  openDocuments.setValue(document.uri, document);
}

function onDidCloseTextDocument(document: TextDocument) {
  if (filterUri(document.uri)) return;
  logger.trace(str`Closed text document ${document}`);
  openDocuments.remove(document.uri);
  for (const map of uriDicts) map.remove(document.uri);
}

function activate(context: ExtensionContext) {
  context.subscriptions.push(
    listenWrapped(workspace.onDidOpenTextDocument, onDidOpenTextDocument),
    listenWrapped(workspace.onDidCloseTextDocument, onDidCloseTextDocument),
  );
}

Modules.register(activate);
