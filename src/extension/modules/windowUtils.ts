import { TimeoutTimer } from "@sergei-dyshel/node";
import { arrayFirstOf } from "@sergei-dyshel/typescript/array";
import { reportAsyncErrors } from "@sergei-dyshel/vscode/error-handling";
import type { StatusBarItem, TextEditor, ThemeColor, ViewColumn } from "vscode";
import { window } from "vscode";
import { setStatusBarErrorBackground } from "../utils/statusBar";

const DEFAULT_TIMEOUT_MS = 3000;

export function showStatusBarMessage(
  text: string,
  options?: {
    color?: ThemeColor | string;
    timeoutMs?: number;
    errorBackground?: boolean;
  },
) {
  if (statusBarMsgItem) statusBarMsgItem.dispose();
  statusBarMsgItem = window.createStatusBarItem();
  statusBarMsgItem.text = text;
  statusBarMsgItem.color = options?.color;
  if (options?.errorBackground) setStatusBarErrorBackground(statusBarMsgItem);

  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  timer.start(clearStatusBarMessage, timeoutMs);
  statusBarMsgItem.show();
}

export function clearStatusBarMessage() {
  if (statusBarMsgItem) statusBarMsgItem.dispose();
}

export function getVisibleEditor(
  viewColumn: ViewColumn,
): TextEditor | undefined {
  return arrayFirstOf(
    window.visibleTextEditors,
    (editor) => editor.viewColumn === viewColumn,
  );
}

/**
 * Save and restore editor and selection
 *
 * Useful when running interactive commands that may "preview" other locations
 */
export async function preserveActiveLocation<T>(
  promise: Promise<T>,
): Promise<T> {
  const prevEditor = window.activeTextEditor;
  const prevSelection = prevEditor?.selection;
  try {
    return await promise;
  } finally {
    if (prevEditor) {
      const newEditor = window.activeTextEditor;
      if (
        newEditor &&
        (newEditor !== prevEditor ||
          !prevSelection!.isEqual(newEditor.selection))
      ) {
        reportAsyncErrors(
          window.showTextDocument(prevEditor.document, {
            selection: prevSelection,
          }),
        );
      }
    }
  }
}

/**
 * Private
 */

let statusBarMsgItem: StatusBarItem | undefined;
const timer = new TimeoutTimer();
