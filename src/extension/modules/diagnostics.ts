import { Dictionary } from "@buzz-dee/typescript-collections";
import { isEmptyRegExp } from "@sergei-dyshel/typescript";
import { DefaultMap } from "@sergei-dyshel/typescript/map";
import { Modules } from "@sergei-dyshel/vscode";
import { listen } from "@sergei-dyshel/vscode/error-handling";
import type {
  DiagnosticChangeEvent,
  ExtensionContext,
  StatusBarItem,
  TextDocument,
  TextEditor,
  Uri,
} from "vscode";
import {
  DiagnosticSeverity,
  languages,
  StatusBarAlignment,
  window,
} from "vscode";
import { configuration } from "../../library/configuration";
import { setStatusBarBackground } from "../utils/statusBar";
import { registerDocumentUriDict } from "./documentCache";

const config = configuration.fileDiagnostics;

let status!: StatusBarItem;
const cache = new Dictionary<
  Uri,
  "hidden" | { errors: number; warnings: number }
>();

function onConfigChanged() {
  cache.clear();
  updateStatus();
}

function onDidChangeDiagnostics(event: DiagnosticChangeEvent) {
  for (const uri of event.uris) cache.remove(uri);
  updateStatus();
}

function editorChanged(_?: TextEditor) {
  updateStatus();
}

/**
 * Count the document's errors and warnings per the file diagnostics settings.
 */
function countDiags(document: TextDocument) {
  const scope = {
    uri: document.uri,
    languageId: document.languageId,
  };
  const show = config.show.get(scope);
  if (!show) {
    return "hidden";
  }
  const excludeMessage = new RegExp(config.excludeMessage.get(scope) ?? "");
  const excludeSource = new RegExp(config.excludeSource.get(scope) ?? "");
  const excludeCodes = config.excludeCodes.get(scope) ?? [];

  const diags = languages.getDiagnostics(document.uri);
  const diagsBySev = new DefaultMap<DiagnosticSeverity, number>(0);
  for (const diag of diags) {
    if (!isEmptyRegExp(excludeMessage) && excludeMessage.test(diag.message))
      continue;
    if (
      !isEmptyRegExp(excludeSource) &&
      diag.source &&
      excludeSource.test(diag.source)
    )
      continue;
    if (diag.code) {
      const code =
        typeof diag.code === "string" || typeof diag.code === "number"
          ? diag.code
          : diag.code.value;
      if (excludeCodes.includes(code)) continue;
    }
    diagsBySev.set(diag.severity, diagsBySev.get(diag.severity) + 1);
  }

  return {
    errors: diagsBySev.get(DiagnosticSeverity.Error),
    warnings: diagsBySev.get(DiagnosticSeverity.Warning),
  };
}

function updateStatus() {
  const editor = window.activeTextEditor;
  if (!editor) {
    status.hide();
    return;
  }

  if (!cache.containsKey(editor.document.uri)) {
    cache.setValue(editor.document.uri, countDiags(editor.document));
  }
  const counts = cache.getValue(editor.document.uri)!;
  if (counts === "hidden") {
    status.hide();
    return;
  }
  const { errors, warnings } = counts;
  status.text = `file: $(error) ${errors} $(warning) ${warnings}`;
  setStatusBarBackground(
    status,
    errors > 0 ? "error" : warnings > 0 ? "warning" : undefined,
  );
  status.show();
}

function activate(context: ExtensionContext) {
  status = window.createStatusBarItem(StatusBarAlignment.Left);
  status.command = "workbench.action.problems.focus";
  context.subscriptions.push(
    status,
    listen(languages.onDidChangeDiagnostics, onDidChangeDiagnostics),
    listen(window.onDidChangeActiveTextEditor, editorChanged),
    config.show.onDidChange(onConfigChanged),
    config.excludeMessage.onDidChange(onConfigChanged),
    config.excludeSource.onDidChange(onConfigChanged),
    config.excludeCodes.onDidChange(onConfigChanged),
  );
  registerDocumentUriDict(cache);
}

Modules.register(activate);
