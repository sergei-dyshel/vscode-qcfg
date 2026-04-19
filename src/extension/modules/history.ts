import {
  getActiveTextEditor,
  locationEquals,
  locationToString,
  showLocation,
} from "@sergei-dyshel/vscode";
import { Commands } from "@sergei-dyshel/vscode";
import { When } from "@sergei-dyshel/vscode/when";
import type {
  ExtensionContext,
  TextDocumentChangeEvent,
  TextEditor,
  ViewColumn,
} from "vscode";
import { commands, window, workspace } from "vscode";
import { assert, assertNotNull, check } from "@sergei-dyshel/typescript/error";
import { InstanceLogger, ModuleLogger } from "@sergei-dyshel/node/logging";
import type { AsyncFunction } from "@sergei-dyshel/typescript/types";
import { DefaultMap } from "@sergei-dyshel/typescript/map";
import { liftOptional } from "@sergei-dyshel/typescript";
import { baseCommandsMetadata } from "../common";
import { getBesideViewColumn } from "../utils/window";
import { listenWrapped } from "./exception";
import { LiveLocationArray, LivePosition } from "./liveLocation";
import { Modules } from "./module";
import { getVisibleEditor } from "./windowUtils";

const MAX_HISTORY_SIZE = 20;

/**
 * Update location before and after awaiting the given promise, which is
 * expected to jump to new location.
 *
 * @param column View column to monitor for changes, defaults to active column.
 * @param onlyWhenChanged Only update history if there was a jump.
 */
export async function updateHistory<T>(
  jump: Thenable<T>,
  options?: {
    column?: ViewColumn;
    onlyWhenChanged?: boolean;
  },
): Promise<T> {
  let column = options?.column;
  if (!column) {
    column = window.activeTextEditor?.viewColumn;
    if (!column) return jump;
  }
  const before = liftOptional(LivePosition.fromEditor)(
    getVisibleEditor(column),
  );
  try {
    return await jump;
  } finally {
    const after = liftOptional(LivePosition.fromEditor)(
      getVisibleEditor(column),
    );
    if (
      !options?.onlyWhenChanged ||
      (after && before && !locationEquals(before, after))
    ) {
      if (before) histories.get(column).push(before);
      if (after) histories.get(column).push(after);
    }
  }
}

/**
 * Wrap async function with exception handler (both sync and async)
 */
export function wrapWithHistoryUpdate<T extends AsyncFunction>(
  func: T,
): (...funcArgs: Parameters<T>) => Promise<Awaited<ReturnType<T>>> {
  return async (...args: Parameters<T>): Promise<Awaited<ReturnType<T>>> =>
    updateHistory(func(...args));
}

// Private

function getActiveColumn() {
  const editor = getActiveTextEditor();
  const viewCol = editor.viewColumn;
  assertNotNull(viewCol, "Current text editor has no view column");
  return viewCol;
}

const logger = new ModuleLogger({ name: "viewColumnHistory" });

class History {
  constructor(private readonly viewColumn: ViewColumn) {
    const editor = getVisibleEditor(viewColumn);
    assertNotNull(editor);
    this.logger = new InstanceLogger(viewColumn.toString(), {
      parent: logger,
    });
  }

  /** Push current position to forward history and go backward */
  async goBackward(editor: TextEditor) {
    assert(editor.viewColumn === this.viewColumn);
    const cur = LivePosition.fromEditor(editor);
    let prev = this.backward.pop();
    check(prev !== undefined, "No backward history");
    if (locationEquals(prev, cur)) {
      prev = this.backward.pop();
      check(prev !== undefined, "No backward history");
    }
    this.forward.push(cur);
    this.logger.debug(`Going backward to ${locationToString(prev)}`);
    await this.show(prev.asPosition);
  }

  private async show(pos: LivePosition) {
    await showLocation(pos, { viewColumn: this.viewColumn });
  }

  async goForward(editor: TextEditor) {
    assert(editor.viewColumn === this.viewColumn);
    const cur = LivePosition.fromEditor(editor);
    const next = this.forward.pop();
    check(next !== undefined, "No forward history");
    this.backward.push(cur);
    this.logger.debug(`Going forward to ${locationToString(next)}`);
    await this.show(next.asPosition);
  }

  get top(): LivePosition | undefined {
    return this.backward.top?.asPosition;
  }

  push(pos: LivePosition) {
    if (this.backward.top && locationEquals(this.backward.top, pos)) return;
    this.backward.push(pos);
    this.forward.clear();
    this.logger.debug(`Pushed ${locationToString(pos)}`);
    while (this.backward.length > MAX_HISTORY_SIZE) this.backward.shift();
  }

  pushOrReplace(pos: LivePosition) {
    const { top, forward, backward } = this;
    if (top) {
      if (Math.abs(top.position.line - pos.position.line) > 4) {
        this.push(pos);
      } else {
        backward.pop();
        forward.clear();
        backward.push(pos);
        this.logger.trace(`Replaced top with ${locationToString(pos)}`);
      }
    } else {
      this.push(pos);
    }
  }

  private readonly logger: InstanceLogger;
  private readonly backward = new LiveLocationArray();
  private readonly forward = new LiveLocationArray();
}

const histories = new DefaultMap<ViewColumn, History>(
  (col) => new History(col),
);

function onDidChangeTextDocument(event: TextDocumentChangeEvent) {
  const editor = window.activeTextEditor;
  if (!editor) return;
  if (editor.document !== event.document) return;
  const column = editor.viewColumn;
  if (!column) return;
  const history = histories.get(column);
  const pos = LivePosition.fromActiveEditor();
  history.pushOrReplace(pos);
}

const peekWhen = When.and(
  When.listFocus,
  When.referenceSearchVisible,
  When.not(When.inputFocus),
  When.not(When.treeElementCanCollapse),
  When.not(When.treeElementCanExpand),
);

@Commands.Global({ ...baseCommandsMetadata, nameInfix: "history" })
// eslint-disable-next-line @typescript-eslint/no-extraneous-class
export class HistoryCommands {
  @Commands.GlobalCommand({
    title: "Update history after running command (passed as argument)",
    commandPalette: false,
  })
  static async wrapCmd(cmd: string) {
    await updateHistory(commands.executeCommand(cmd));
  }

  @Commands.GlobalCommand({
    title: "Go backward in history",
    keybinding: "cmd+o",
  })
  static async backward() {
    const editor = getActiveTextEditor();
    await histories.get(getActiveColumn()).goBackward(editor);
  }

  @Commands.GlobalCommand({
    title: "Go forward in history",
    keybinding: "cmd+i",
  })
  static async forward() {
    const editor = getActiveTextEditor();
    await histories.get(getActiveColumn()).goForward(editor);
  }
}

@Commands.Global({ ...baseCommandsMetadata, nameInfix: "peek" })
// eslint-disable-next-line @typescript-eslint/no-extraneous-class
export class PeekCommands {
  @Commands.GlobalCommand({
    title: "Open reference",
    commandPalette: false,
    keybinding: { key: "enter", when: peekWhen },
  })
  static async openReference() {
    return updateHistory(commands.executeCommand("openReference"));
  }

  @Commands.GlobalCommand({
    title: "Open reference to side",
    commandPalette: false,
    keybinding: { key: "cmd+enter", when: peekWhen },
  })
  static async openReferenceToSide() {
    return updateHistory(commands.executeCommand("openReferenceToSide"), {
      column: getBesideViewColumn(),
    });
  }
}

function activate(context: ExtensionContext) {
  context.subscriptions.push(
    listenWrapped(workspace.onDidChangeTextDocument, onDidChangeTextDocument),
  );
}

Modules.register(activate);
