import { assertNotNull } from "@sergei-dyshel/typescript/error";
import { Commands } from "@sergei-dyshel/vscode";
import * as luxon from "luxon";
import { join } from "node:path";
import type { ExtensionContext, TextEditor } from "vscode";
import { commands, Uri, ViewColumn, window, workspace } from "vscode";
import { baseCommandsMetadata } from "../common";
import { getConfiguration } from "../utils/configuration";
import { getWorkspaceRoot } from "../utils/workspace";
import { ConfigSectionWatcher } from "./configWatcher";
import { listenAsyncWrapped } from "./exception";
import { getWorkspaceFolderByName } from "./fileUtils";
import { Modules } from "./module";
import { getVisibleEditor } from "./windowUtils";

const autoMarkdownPreview = new ConfigSectionWatcher(
  "qcfg.autoMarkdownPreview",
);

async function onEditorChanged(editor: TextEditor | undefined) {
  if (!editor) return;

  if (!autoMarkdownPreview.value) return;

  if (editor.document.languageId !== "markdown") return;

  // only act if changed editor in first column
  if (editor.viewColumn !== ViewColumn.One) return;

  // either second column not present or there is already some webview there
  if (!getVisibleEditor(ViewColumn.Two)) return;

  await commands.executeCommand("markdown.showPreviewToSide");
  await window.showTextDocument(editor.document, editor.viewColumn);
}

async function newNote() {
  const config = getConfiguration();

  let rootPath = getWorkspaceRoot();
  assertNotNull(rootPath, "No workspace folder is opened");
  if ((workspace.workspaceFolders?.length ?? 1) > 1) {
    // multiple workspace folders
    const folderName = config.get("qcfg.newNote.folder");
    assertNotNull(
      folderName,
      `"qcfg.newNote.folder" not defined for multi-folder workspace`,
    );
    const folder = getWorkspaceFolderByName(folderName);
    assertNotNull(folder, `There is no workspace folder "${folderName}"`);
    rootPath = folder.uri.fsPath;
  }

  const notePath = config.get("qcfg.newNote.path");
  assertNotNull(notePath, `"qcfg.newNote.path" not defined`);
  const fileName = luxon.DateTime.now().toFormat("yyyy-MM-dd HH-mm");
  const newFile = Uri.parse(
    "untitled:" + join(rootPath, notePath, fileName + ".md"),
  );
  const document = await workspace.openTextDocument(newFile);
  await window.showTextDocument(document);
  await commands.executeCommand("workbench.action.files.save");
  await commands.executeCommand("fileutils.renameFile");
}

// eslint-disable-next-line unicorn/no-null
@Commands.Global({ ...baseCommandsMetadata, nameInfix: null })
// eslint-disable-next-line @typescript-eslint/no-extraneous-class
export class NotesCommands {
  @Commands.GlobalCommand({ title: "New note" })
  static async newNote() {
    return newNote();
  }
}

function activate(context: ExtensionContext) {
  context.subscriptions.push(
    listenAsyncWrapped(window.onDidChangeActiveTextEditor, onEditorChanged),
    autoMarkdownPreview.register(),
  );
}

Modules.register(activate);
