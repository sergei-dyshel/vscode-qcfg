import { Commands } from "@sergei-dyshel/vscode";
import { reportAsyncErrors } from "@sergei-dyshel/vscode/error-handling";
import type { ExtensionContext } from "vscode";
import { commands, window } from "vscode";
import { baseCommandsMetadata } from "../common";
import { Modules } from "./module";

let errorMessagesEnabled = true;

/**
 * Execute command and handle errors with standardly
 */
export function executeCommandHandled(command: string, ...rest: any[]) {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
  reportAsyncErrors(commands.executeCommand(command, ...rest));
}

@Commands.Global({ ...baseCommandsMetadata, nameInfix: "errors" })
export class ErrorCommands {
  @Commands.GlobalCommand({
    title: "Toggle displaying qcfg errors as messages",
  })
  static async toggleMessages() {
    errorMessagesEnabled = !errorMessagesEnabled;
    const text = errorMessagesEnabled ? "ENABLED" : "DISABLED";
    return window.showInformationMessage("qcfg: Error messages " + text);
  }
}

function activate(context: ExtensionContext) {
  console.info("Extension path: " + context.extensionPath);
}

Modules.register(activate);
