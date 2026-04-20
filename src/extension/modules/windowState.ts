import { asyncWait } from "@sergei-dyshel/node/async";
import { Commands } from "@sergei-dyshel/vscode";
import type { ExtensionContext, WindowState } from "vscode";
import { window } from "vscode";
import { baseCommandsMetadata } from "../common";
import { logger } from "../logging";
import { handleAsyncStd, listenWrapped } from "./exception";
import { Modules } from "./module";
import { runSubprocessSync } from "./subprocess";

// eslint-disable-next-line @typescript-eslint/require-await
async function callHammerspoon(
  funcName: string,
  ...args: Array<number | string>
) {
  const params = args
    .map((x) => {
      if (typeof x === "number") return x.toString();
      return JSON.stringify(x);
    })
    .join(", ");
  const callExpr = `${funcName}(${params})`;
  // XXX: for some reason calling async makes `hs` command stuck
  return runSubprocessSync(["hs", "-c", callExpr]);
}

export async function focusWindow() {
  if (!windowId) {
    logger.warn("Window ID not set yet, can not focus");
    return;
  }
  logger.info("Focusing current window");
  await callHammerspoon("ipcFocusWindow", windowId);
  handleAsyncStd(
    asyncWait(
      `window ${windowId} to be focused`,
      100, // intervalMs
      3000, // timeoutMs
      async () => windowId === (await tryGetActiveWindowId()),
    ),
  );
}

/**
 * Whether current window is focused
 */
export function isWindowFocused() {
  return currentState.focused;
}

let windowId: number | undefined;

async function tryGetActiveWindowId() {
  const result = await callHammerspoon("ipcGetWindowId");
  return Number(result.stdout);
}

function windowStateChanged(state: WindowState) {
  currentState = state;
  const msg = state.focused ? "Focused" : "Unfocused";
  logger.trace(msg);
}

async function getInitialWindowId() {
  if (!window.state.focused) return;
  const newWindowId = await tryGetActiveWindowId();
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
  if (!window.state.focused) return;
  windowId = newWindowId;
  logger.info(`Current window id: ${windowId}`);
}

@Commands.Global({ ...baseCommandsMetadata, nameInfix: "window" })
// eslint-disable-next-line @typescript-eslint/no-extraneous-class
export class WindowStateCommands {
  @Commands.GlobalCommand({ title: "Focus window" })
  static async focus() {
    return focusWindow();
  }
}

// eslint-disable-next-line @typescript-eslint/no-empty-function
function activate(context: ExtensionContext) {
  handleAsyncStd(getInitialWindowId());

  context.subscriptions.push(
    listenWrapped(window.onDidChangeWindowState, windowStateChanged),
  );
}

let currentState: WindowState;

Modules.register(activate);
