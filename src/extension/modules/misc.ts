import {
  Commands,
  defineCommonDebugCommands,
  getActiveTextEditor,
  Modules,
  PersistentStringQuickPick,
} from "@sergei-dyshel/vscode";
import { openDeveloperTools } from "@sergei-dyshel/vscode/builtin-commands";
import { listen } from "@sergei-dyshel/vscode/error-handling";
import { spawn } from "node:child_process";
import { realpath } from "node:fs/promises";
import { dirname } from "node:path";
import { setTimeout } from "node:timers/promises";
import type { ExtensionContext, TextEditor } from "vscode";
import {
  commands,
  Selection,
  TabInputTextDiff,
  Uri,
  window,
  workspace,
} from "vscode";
import { configuration } from "../../library/configuration";
import { baseCommandsMetadata, baseSharedCommandsMetadata } from "../common";
import { logger } from "../logging";
import { getDocumentRootThrowing } from "../utils/document";
import { executeSubprocess } from "./subprocess";

function openOrCreateTerminal(name: string, cwd: string) {
  for (const term of window.terminals) {
    if (term.name === name) {
      term.show();
      return;
    }
  }
  const terminal = window.createTerminal({ name, cwd });
  terminal.show();
}

async function autoOpenRealPath(editor: TextEditor | undefined) {
  if (!editor) return;
  const uri = editor.document.uri;
  if (uri.scheme !== "file") return;
  if (
    window.tabGroups.activeTabGroup.activeTab?.input instanceof TabInputTextDiff
  )
    return;
  const path = await realpath(uri.fsPath);
  if (path === uri.fsPath) return;
  // give some time to editor to jump to some location
  await setTimeout(200 /* ms */);
  await window.showTextDocument(Uri.file(path), {
    selection: getActiveTextEditor().selection,
  });
}

function checkSpawnTime() {
  const start = Date.now();
  spawn("ls", ["."]);
  logger.info(`spawn sync time: ${Date.now() - start}`);
}

function activate(context: ExtensionContext) {
  checkSpawnTime();
  context.subscriptions.push(
    listen(window.onDidChangeActiveTextEditor, autoOpenRealPath),
  );
}

@Commands.Global({ ...baseCommandsMetadata, nameInfix: "terminal" })
export class TerminalCommands {
  @Commands.GlobalCommand({
    title: "Open terminal in current workspace folder",
  })
  static inWorkspaceFolder() {
    const document = getActiveTextEditor().document;
    const { workspaceFolder: wsFolder } = getDocumentRootThrowing(
      document.fileName,
    );
    openOrCreateTerminal(wsFolder.name, wsFolder.uri.fsPath);
  }

  @Commands.GlobalCommand({ title: "Open terminal in current file's folder" })
  static inFileFolder() {
    const document = getActiveTextEditor().document;
    const relPath = workspace.asRelativePath(document.fileName);
    const name = dirname(relPath);
    openOrCreateTerminal(name, dirname(document.fileName));
  }
}

@Commands.Global({ ...baseCommandsMetadata, nameInfix: null })
export class MiscCommands {
  @Commands.GlobalCommand({
    title: "Run command",
    keybinding: "cmd+shift+;",
  })
  static async runCommand() {
    const allCommands = await commands.getCommands();
    const qp = new PersistentStringQuickPick("qcfg.runCommand", allCommands);
    const cmd = await qp.select();
    if (cmd) {
      logger.info(`Running command ${cmd}`);
      try {
        await commands.executeCommand(cmd);
      } finally {
        logger.info(`Finished command ${cmd}`);
      }
    }
  }

  @Commands.GlobalCommand({
    title: "Dump extension host environment variables",
  })
  static async dumpExtensionHostEnv() {
    const env = process.env;
    logger.info("Extension host environment:", env);
    await openDeveloperTools();
  }

  @Commands.GlobalCommand({ title: "Open in external application" })
  static async openInExternalApp() {
    const curFile = getActiveTextEditor().document.fileName;
    return executeSubprocess(["open", curFile]);
  }

  @Commands.GlobalCommand({ title: "Show in OS file manager" })
  static async showInFileManager() {
    const curFile = getActiveTextEditor().document.fileName;
    return executeSubprocess(["open", "--reveal", curFile]);
  }

  @Commands.GlobalCommand({ title: "Open current file with its real path" })
  static async openRealPath() {
    const editor = getActiveTextEditor();
    const path = await realpath(editor.document.fileName);
    await window.showTextDocument(Uri.file(path), {
      selection: editor.selection,
    });
  }

  @Commands.GlobalCommand({ title: "Go to character position" })
  static async goToCharacterPosition() {
    const editor = getActiveTextEditor();
    const offset = await window.showInputBox({
      title: "Enter character offset",
      prompt: "Enter number",
      validateInput: (value) =>
        Number.isNaN(Number.parseInt(value))
          ? "Value is not a number"
          : undefined,
    });
    if (!offset) return;
    const cursor = editor.document.positionAt(Number.parseInt(offset));
    editor.selection = new Selection(cursor, cursor);
    editor.revealRange(editor.selection);
  }
}

defineCommonDebugCommands(baseSharedCommandsMetadata, {
  openPathExternalConfig: configuration.general.openPathExternal,
});

Modules.register(activate);
