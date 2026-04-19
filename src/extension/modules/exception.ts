/* eslint-disable @typescript-eslint/no-explicit-any */

import {
  NonCriticalError,
  wrapWithCatch,
} from "@sergei-dyshel/typescript/error";
import type {
  AnyFunction,
  AsyncFunction,
  VoidFunction,
} from "@sergei-dyshel/typescript/types";
import {
  type DisposableLike,
  Message,
  showLogChannel,
} from "@sergei-dyshel/vscode";
import type {
  Event,
  ExtensionContext,
  TextEditor,
  TextEditorEdit,
} from "vscode";
import { commands, window } from "vscode";
import { logger } from "../logging";
import { Commands } from "@sergei-dyshel/vscode";
import { baseCommandsMetadata } from "../common";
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
 * Takes sync or async function and returns it where exceptions are handled
 */
export function handleErrors<T extends AnyFunction>(func: T) {
  return wrapWithCatch(func, stdErrorHandler);
}

/**
 * Takes async function and returns it where sync/async exceptions are
 * standardly handled.
 *
 * `error` - error message prefix
 */
export function handleErrorsAsync<T extends AsyncFunction>(
  func: T,
  prefix?: string,
) {
  return wrapWithCatch(func, createStdErrorHandler(prefix));
}

export function registerAsyncCommandWrapped(
  command: string,
  callback: AsyncFunction,
  thisArg?: any,
): DisposableLike {
  return registerCommandWrapped(command, callback, thisArg);
}

export function registerCommandWrapped(
  command: string,
  callback: (...args: any[]) => void | Promise<void>,
  thisArg?: any,
): DisposableLike {
  return commands.registerCommand(
    command,
    wrapWithCatch(callback, (error) => {
      handleErrorDuringCommand(command, error);
    }),
    thisArg,
  );
}

export function registerSyncCommandWrapped(
  command: string,
  callback: VoidFunction,
  thisArg?: any,
): DisposableLike {
  return registerCommandWrapped(command, callback, thisArg);
}

export function registerTextEditorCommandWrapped(
  command: string,
  callback: (
    textEditor: TextEditor,
    edit: TextEditorEdit,
    ...args: any[]
  ) => void,
  thisArg?: any,
): DisposableLike {
  return commands.registerTextEditorCommand(
    command,
    wrapWithCatch(callback, (error) => {
      handleErrorDuringCommand(command, error);
    }),
    thisArg,
  );
}

export function listenWrapped<T>(
  event: Event<T>,
  listener: (e: T) => void | Promise<void>,
): DisposableLike {
  return event(wrapWithCatch(listener, handleErrorDuringEvent));
}

export function listenAsyncWrapped<T>(
  event: Event<T>,
  listener: (e: T) => Promise<void>,
): DisposableLike {
  return listenWrapped(event, listener);
}

/**
 * Evaluate promise and handle async error with {@link stdErrorHandler}
 */
export function handleAsyncStd(promise: unknown): void {
  if (promise instanceof Promise)
    promise.then(undefined, (err) => {
      stdErrorHandler(err);
    });
}

/**
 * Call async function and handle sync/async errors
 */
export function handleStd(func: () => unknown): void {
  try {
    handleAsyncStd(func());
  } catch (err: unknown) {
    stdErrorHandler(err);
  }
}

/**
 * Execute command and handle errors with standardly
 */
export function executeCommandHandled(command: string, ...rest: any[]) {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
  handleAsyncStd(commands.executeCommand(command, ...rest));
}

// private

function simplifyErrorStack(stack: string) {
  const idx = stack.search(/\n\s+at.*extensionHostProcess.js/);
  if (idx !== -1) stack = stack.slice(0, Math.max(0, idx));
  return stack.replaceAll(extensionContext().extensionPath + "/", "");
}

function handleErrorDuringCommand(command: string, error: any) {
  try {
    stdErrorHandler(error, `Command "${command}": `, {
      alwaysShowMessage: true,
    });
  } catch {
    // prevent vscode showing error popup again
  }
}

function createStdErrorHandler(prefix?: string) {
  return (error: any) => stdErrorHandler(error, prefix);
}

function handleErrorDuringEvent(error: any) {
  stdErrorHandler(error, "Event: ");
}

@Commands.Global({ ...baseCommandsMetadata, nameInfix: "errors" })
// eslint-disable-next-line @typescript-eslint/no-extraneous-class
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
