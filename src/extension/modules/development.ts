import { str } from "@sergei-dyshel/typescript";
import { pick } from "@sergei-dyshel/typescript/object";
import { Commands, Extensions, showLogChannel } from "@sergei-dyshel/vscode";
import { openDeveloperTools } from "@sergei-dyshel/vscode/builtin-commands";
import type { ExtensionContext } from "vscode";
import { window } from "vscode";
import { baseCommandsMetadata } from "../common";
import { logger } from "../logging";
import { Modules } from "./module";

@Commands.Global({
  ...baseCommandsMetadata,
  // eslint-disable-next-line unicorn/no-null
  nameInfix: null,
  commandPalette: false,
})
// eslint-disable-next-line @typescript-eslint/no-extraneous-class
export class DevelopmentCommands {
  @Commands.GlobalCommand({ title: "Dump context" })
  static async dumpContext() {
    console.log(
      pick(window, "activeTextEditor", "tabGroups", "visibleTextEditors"),
    );
    await openDeveloperTools();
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

// eslint-disable-next-line @typescript-eslint/no-empty-function
function activate(_context: ExtensionContext) {}

Modules.register(activate);
