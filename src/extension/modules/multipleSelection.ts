import { getActiveTextEditor, rangeToString } from "@sergei-dyshel/vscode";
import { Commands } from "@sergei-dyshel/vscode";
import { When } from "@sergei-dyshel/vscode/when";
import type {
  ExtensionContext,
  TextEditor,
  TextEditorSelectionChangeEvent,
} from "vscode";
import { window } from "vscode";
import { logger } from "../logging";
import { lazyValue, str } from "@sergei-dyshel/typescript";
import { baseCommandsMetadata } from "../common";
import { handleAsyncStd, listenWrapped } from "./exception";
import { Modules } from "./module";

const qcfgMultipleSelectionsMarker = new When.UserBooleanContext(
  "qcfgMultipleSelectionsMarker",
);

const selectionIndex = new Map<TextEditor, number>();
const decorationType = lazyValue(() =>
  window.createTextEditorDecorationType({
    outline: "2px solid white",
  }),
);

function clearMark(editor: TextEditor) {
  selectionIndex.delete(editor);
  editor.setDecorations(decorationType(), []);
  handleAsyncStd(qcfgMultipleSelectionsMarker.unset());
}

function updateMark(editor: TextEditor, index: number) {
  const selections = editor.selections;
  if (index < 0 || index >= selections.length)
    throw new Error("Invalid selection index");
  selectionIndex.set(editor, index);
  const range = selections[index];
  editor.setDecorations(decorationType(), []);
  editor.setDecorations(decorationType(), [range]);
  editor.revealRange(range);
  handleAsyncStd(qcfgMultipleSelectionsMarker.set());
  logger.debug(
    str`${editor}: marking selection #${index} out of ${selections.length}, range ${rangeToString(range)}`,
  );
}

function onSelectionChanged(event: TextEditorSelectionChangeEvent) {
  const editor = event.textEditor;
  const index = selectionIndex.get(editor);
  if (!index) {
    clearMark(editor);
    return;
  }
  const selections = event.selections;
  if (selections.length === 1) clearMark(editor);
  else if (index === selections.length - 2) updateMark(editor, index + 1);
  else if (index > selections.length - 1)
    updateMark(editor, selections.length - 1);
}

function moveMark(down: boolean) {
  const editor = getActiveTextEditor();
  const selections = editor.selections;
  if (selections.length === 1) return;
  const index = selectionIndex.get(editor);
  if (index === undefined) {
    updateMark(editor, down ? 0 : selections.length - 1);
  } else {
    let newIndex = (index + (down ? 1 : -1)) % selections.length;
    if (newIndex === -1) newIndex = selections.length - 1;
    updateMark(editor, newIndex);
  }
}

const multiSelWhen = When.and(
  When.editorTextFocus,
  When.editorHasMultipleSelections,
  When.not(When.suggestWidgetVisible),
);

@Commands.Global({ ...baseCommandsMetadata, nameInfix: "multipleSelection" })
// eslint-disable-next-line @typescript-eslint/no-extraneous-class
export class MultipleSelectionCommands {
  @Commands.GlobalCommand({
    title: "Multiple selections - unselect marked",
    commandPalette: false,
    keybinding: { key: "tab", when: multiSelWhen },
  })
  static unselectMarked() {
    const editor = getActiveTextEditor();
    const index = selectionIndex.get(editor);
    if (!index) return;
    editor.selections = editor.selections.filter((_, idx) => idx !== index);
    const selections = editor.selections;
    if (selections.length === 1) clearMark(editor);
    else if (index === selections.length - 2) updateMark(editor, index + 1);
    else if (index > selections.length - 1)
      updateMark(editor, selections.length - 1);
  }

  @Commands.GlobalCommand({
    title: "Multiple selections - mark next",
    commandPalette: false,
    keybinding: { key: "down", when: multiSelWhen },
  })
  static moveMarkDown() {
    moveMark(true /* down */);
  }

  @Commands.GlobalCommand({
    title: "Multiple selections - mark prev",
    commandPalette: false,
    keybinding: { key: "up", when: multiSelWhen },
  })
  static moveMarkUp() {
    moveMark(false /* up */);
  }

  @Commands.GlobalCommand({
    title: "Multiple selections - reset selection to mark",
    commandPalette: false,
    keybinding: {
      key: "escape",
      when: When.and(multiSelWhen, qcfgMultipleSelectionsMarker),
    },
  })
  static resetToMark() {
    const editor = getActiveTextEditor();
    const index = selectionIndex.get(editor)!;
    editor.selection = editor.selections[index];
  }
}

function activate(context: ExtensionContext) {
  context.subscriptions.push(
    listenWrapped(window.onDidChangeTextEditorSelection, onSelectionChanged),
  );
}

Modules.register(activate);
