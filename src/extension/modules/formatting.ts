import { Commands } from "@sergei-dyshel/vscode";
import type { SourceControlResourceState, Uri } from "vscode";
import { commands, window } from "vscode";
import { baseCommandsMetadata } from "../common";
import { logger } from "../logging";
import { Modules } from "@sergei-dyshel/vscode";

// inspired by https://github.com/lacroixdavid1/vscode-format-context-menu

async function execCommandOnDocuments(command: string, uris: Uri[]) {
  for (const uri of uris) {
    try {
      await window.showTextDocument(uri);
    } catch (err: unknown) {
      logger.error(`Could not open "${uri}": ${String(err)}`);
      continue;
    }
    try {
      await commands.executeCommand(command);
    } catch (err: unknown) {
      logger.error(`Could not format "${uri}": ${String(err)}`);
    }
  }
}

@Commands.Global({
  ...baseCommandsMetadata,
  nameInfix: "explorer",
  commandPalette: false,
})
export class ExplorerFormattingCommands {
  @Commands.GlobalCommand({
    title: "Format",
    menus: { [Commands.Menu.EXPLORER_CONTEXT]: {} },
  })
  static async format(clickedFile: Uri, selectedFiles: Uri[]) {
    return execCommandOnDocuments(
      "editor.action.formatDocument",
      selectedFiles.length === 0 ? [clickedFile] : selectedFiles,
    );
  }

  @Commands.GlobalCommand({
    title: "Organize imports",
    menus: { [Commands.Menu.EXPLORER_CONTEXT]: {} },
  })
  static async organizeImports(clickedFile: Uri, selectedFiles: Uri[]) {
    return execCommandOnDocuments(
      "editor.action.organizeImports",
      selectedFiles.length === 0 ? [clickedFile] : selectedFiles,
    );
  }
}

@Commands.Global({
  ...baseCommandsMetadata,
  nameInfix: "scm",
  commandPalette: false,
})
export class ScmFormattingCommands {
  @Commands.GlobalCommand({
    title: "Format selected files",
    menus: { [Commands.Menu.SCM_RESOURCE_CONTEXT]: {} },
  })
  static async format(...selectedFiles: SourceControlResourceState[]) {
    return execCommandOnDocuments(
      "editor.action.formatDocument",
      selectedFiles.map((x) => x.resourceUri),
    );
  }
}

Modules.register(() => {});
