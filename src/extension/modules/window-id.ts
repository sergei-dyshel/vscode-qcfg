/**
 * @file Receive current window ID from vscode-qcfg-ui and inject it into
 *   extension host environment vars.
 */

import { VSCODE_WINDOW_ID_ENV } from "@sergei-dyshel/node";
import { Modules, type ExtensionContext } from "@sergei-dyshel/vscode";
import { setWindowId } from "../../interop";
import { logger } from "../logging";

let windowId: number | undefined;

function onSetWindowId(id: number) {
  if (windowId === id) return;
  windowId = id;
  logger.info(`Window ID: ${windowId}`);
  process.env[VSCODE_WINDOW_ID_ENV] = String(windowId);
}

function activate(context: ExtensionContext.Type) {
  context.subscriptions.push(setWindowId.register(onSetWindowId));
}

Modules.register(activate);
