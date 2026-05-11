import { Dictionary } from "@buzz-dee/typescript-collections";
import { str } from "@sergei-dyshel/typescript";
import { listen } from "@sergei-dyshel/vscode/error-handling";
import type { ExtensionContext, TextDocument, Uri } from "vscode";
import { workspace } from "vscode";
import { logger } from "../logging";
import { Modules } from "@sergei-dyshel/vscode";

export function registerDocumentUriDict<V>(dict: Dictionary<Uri, V>) {
  uriDicts.push(dict);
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
    listen(workspace.onDidOpenTextDocument, onDidOpenTextDocument),
    listen(workspace.onDidCloseTextDocument, onDidCloseTextDocument),
  );
}

Modules.register(activate);
