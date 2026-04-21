/* eslint-disable @typescript-eslint/no-explicit-any */

import { NonCriticalError } from "@sergei-dyshel/typescript/error";
import { Commands, Message, showLogChannel } from "@sergei-dyshel/vscode";
import { reportAsyncErrors } from "@sergei-dyshel/vscode/error-handling";
import type { ExtensionContext } from "vscode";
import { commands, window } from "vscode";
import { baseCommandsMetadata } from "../common";
import { logger } from "../logging";
import { extensionContext } from "../utils/extensionContext";
import { Modules } from "./module";

let errorMessagesEnabled = true;

export interface StdErrorHandlerOptions {
  /** Show error message despite being temporarily disabled */
  alwaysShowMessage: boolean;
}

export function stdErrorHandler(
  error: any,
  prefix?: string,
  options?: StdErrorHandlerOptions,
): never {
  if (error instanceof NonCriticalError) {
    logger.info(`${prefix}Check failed: ${error.message}`);
    Message.short(error.message);
  } else {
    logger.error(`${prefix}${String(error)}`);
    console.error(error);
    if (error instanceof Error) {
      const stack = simplifyErrorStack(error.stack ?? "");
      logger.error(stack);
    } else if (typeof error === "object" && "stack" in error) {
      const stack = simplifyErrorStack(String(error.stack ?? ""));
      logger.error(stack);
    }
    if (errorMessagesEnabled || options?.alwaysShowMessage) {
      const SHOW_OUTPUT = "Show output panel";
      // eslint-disable-next-line @typescript-eslint/no-floating-promises
      window
        .showErrorMessage(`${prefix}${error}`, SHOW_OUTPUT)
        .then((item: string | undefined) => {
          if (SHOW_OUTPUT === item) {
            // avoid circular dependency
            showLogChannel();
          }
        });
    }
  }
  throw error;
}

/**
 * Execute command and handle errors with standardly
 */
export function executeCommandHandled(command: string, ...rest: any[]) {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
  reportAsyncErrors(commands.executeCommand(command, ...rest));
}

// private

function simplifyErrorStack(stack: string) {
  const idx = stack.search(/\n\s+at.*extensionHostProcess.js/);
  if (idx !== -1) stack = stack.slice(0, Math.max(0, idx));
  return stack.replaceAll(extensionContext().extensionPath + "/", "");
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
