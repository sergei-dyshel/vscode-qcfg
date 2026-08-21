import {
  Commands,
  defineCommonDebugCommands,
  getActiveTextEditor,
  Message,
  Modules,
  PersistentGenericQuickPick,
} from "@sergei-dyshel/vscode";
import {
  getAllCommands,
  openDeveloperTools,
} from "@sergei-dyshel/vscode/builtin-commands";
import { listen } from "@sergei-dyshel/vscode/error-handling";
import { BuiltinIcon } from "@sergei-dyshel/vscode/icon";
import { spawn } from "node:child_process";
import { realpath } from "node:fs/promises";
import { dirname } from "node:path";
import { setTimeout } from "node:timers/promises";
import { inspect } from "node:util";
import type { ExtensionContext, TextEditor } from "vscode";
import {
  commands,
  env,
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

// REFACTOR: move to qcfg-ui
@Commands.Global({ ...baseCommandsMetadata, nameInfix: null })
export class MiscCommands {
  @Commands.GlobalCommand({
    title: "Run command",
    keybinding: "cmd+shift+;",
  })
  static async runCommand() {
    const ids = await commands.getCommands();
    const infos = await getAllCommands();
    const infoMap = new Map(infos.map((info) => [info.command, info]));
    const cmds = ids.map((id) => ({
      id,
      info: infoMap.get(id),
    }));
    const qp = new PersistentGenericQuickPick(
      (cmd) => {
        const description = cmd.info
          ? cmd.info.label +
            (cmd.info.keybinding === "Not set"
              ? ""
              : ` (${cmd.info.keybinding})`)
          : undefined;
        return {
          label: cmd.id,
          description,
          detail: cmd.info?.description,
          itemButtons: new Map([
            [
              { iconPath: BuiltinIcon.COPY.themeIcon, tooltip: "Copy ID" },
              () => {
                void env.clipboard.writeText(cmd.id);
              },
            ],
          ]),
        };
      },
      (cmd) => cmd.id,
      "qcfg.runCommand",
      cmds,
    );
    const cmd = await qp.select();
    if (cmd) {
      logger.info(`Running command ${cmd.id}`);
      try {
        const result = await commands.executeCommand(cmd.id);
        if (result) {
          void Message.select(
            "info",
            "Command returned non-null result. Where to dump it?",
            [
              "Console",
              () => {
                console.log(`Result of command "${cmd.id}"`, result);
                return openDeveloperTools();
              },
            ],
            [
              "Editor (inspect)",
              async () => {
                return window.showTextDocument(
                  await workspace.openTextDocument({
                    content:
                      typeof result === "string"
                        ? result
                        : inspect(result, { depth: 5 }),
                  }),
                );
              },
            ],
            [
              "Editor (JSON)",
              async () => {
                return window.showTextDocument(
                  await workspace.openTextDocument({
                    language: "json",
                    content:
                      typeof result === "string"
                        ? result
                        : JSON.stringify(result, undefined, 2 /* indent */),
                  }),
                );
              },
            ],
          );
        }
      } finally {
        logger.info(`Finished command ${cmd.id}`);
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
