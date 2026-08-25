import { str } from "@sergei-dyshel/typescript";
import { pick } from "@sergei-dyshel/typescript/object";
import {
  BuiltinCommand,
  Commands,
  Extensions,
  showLogChannel,
} from "@sergei-dyshel/vscode";
import { window } from "vscode";
import { baseCommandsMetadata } from "../common";
import { logger } from "../logging";

@Commands.Global({
  ...baseCommandsMetadata,

  nameInfix: null,
  commandPalette: false,
})
export class DevelopmentCommands {
  @Commands.GlobalCommand({ title: "Dump context" })
  static async dumpContext() {
    console.log(
      pick(window, "activeTextEditor", "tabGroups", "visibleTextEditors"),
    );
    await BuiltinCommand.openDeveloperTools();
  }

  @Commands.GlobalCommand({ title: "Dump extensions" })
  static async dumpExtensions() {
    const installedExtensions = await Extensions.listInstalled();
    for (const { id, extensionPath, version, time } of installedExtensions) {
      const info = { id, extensionPath, version, time };
      logger.info(str`Extension: ${info}`);
    }
    showLogChannel();
  }
}
