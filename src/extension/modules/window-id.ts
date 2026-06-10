/**
 * @file Get current window ID from vscode-qcfg-ui and inject it into extension
 *   host environment vars.
 */

import { ExtensionContext, Modules } from "@sergei-dyshel/vscode";
import {
  listen,
  reportAsyncErrors,
} from "@sergei-dyshel/vscode/error-handling";
import { setTimeout } from "node:timers/promises";
import type { WindowState } from "vscode";
import { window } from "vscode";
import { getWindowId } from "../../interop";
import { logger } from "../logging";

let windowId: number | undefined;

async function onWindowStateChanged(state: WindowState) {
  if (!state.focused) return;
  if (windowId) return;

  // wait 1 second for vscode-qcfg-ui to query window id
  await setTimeout(1000 /* ms */);
  windowId = await getWindowId.run();
  if (!windowId) return;

  logger.info(`Window ID: ${windowId}`);
  process.env["VSCODE_WINDOW_ID"] = String(windowId);
}

async function registerOnWindowStateChanged(): Promise<void> {
  await setTimeout(500 /* ms */);
  if (!(await getWindowId.exists())) return registerOnWindowStateChanged();
  ExtensionContext.get().subscriptions.push(
    listen(window.onDidChangeWindowState, onWindowStateChanged),
  );
  await onWindowStateChanged(window.state);
}

function activate(_context: ExtensionContext.Type) {
  reportAsyncErrors(registerOnWindowStateChanged());
}

Modules.register(activate);
