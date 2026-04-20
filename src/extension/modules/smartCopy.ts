import { lazyValue } from "@sergei-dyshel/typescript";
import { check } from "@sergei-dyshel/typescript/error";
import {
  Commands,
  getActiveTextEditor,
  positionAsRange,
  rangeAsSelection,
  rangeExpandLinewise,
  rangeFromPosition,
  rangeIsLinewise,
} from "@sergei-dyshel/vscode";
import { When } from "@sergei-dyshel/vscode/when";
import type { ExtensionContext, TextEditor } from "vscode";
import { commands, env, Range, ThemeColor, workspace } from "vscode";
import { baseCommandsMetadata } from "../common";
import { RangeDecorator } from "../utils/decoration";
import { expandSelectionLinewise, replaceText } from "./editing";
import { listenWrapped } from "./exception";
import { Modules } from "./module";
import { swapRanges, trimWhitespace } from "./textUtils";

let mark:
  | undefined
  | {
      editor: TextEditor;
      range: Range;
      text: string;
    };

const decorator = lazyValue(
  () =>
    new RangeDecorator(
      {
        borderWidth: "0px 0px 0px 4px",
      },
      {
        borderWidth: "0px 4px 0px 0px",
      },
      {
        borderStyle: "solid",
        borderColor: new ThemeColor("editor.selectionBackground"),
      },
    ),
);

async function normalCopy() {
  return commands.executeCommand("editor.action.clipboardCopyAction");
}

async function markAndCopy(editor: TextEditor, range: Range) {
  if (mark) decorator().clear(mark.editor);
  decorator().decorate(editor, [range]);
  mark = {
    editor,
    range,
    text: editor.document.getText(range),
  };
  return normalCopy();
}

async function markAndCopySelection() {
  const editor = getActiveTextEditor();
  return markAndCopy(editor, editor.selection);
}

async function isMarked(editor: TextEditor, range: Range) {
  if (!mark) return false;

  const rangeIsMarked =
    mark.editor === editor &&
    mark.range.isEqual(range) &&
    mark.text === editor.document.getText(range);

  if (!rangeIsMarked) return false;

  if (mark.text !== (await env.clipboard.readText())) {
    invalidateMark();
    return false;
  }
  return true;
}

async function isMarkValid() {
  const result =
    mark !== undefined && (await isMarked(mark.editor, mark.range));
  return result;
}

async function smartCopy() {
  const editor = getActiveTextEditor();
  const document = editor.document;

  if (editor.selections.length > 1) return normalCopy();

  const selection = editor.selection;
  if (selection.isEmpty) {
    if (document.lineAt(selection.active.line).isEmptyOrWhitespace) {
      return;
    }
    if (await isMarked(editor, rangeExpandLinewise(selection))) {
      await commands.executeCommand("editor.action.smartSelect.expand");
      return markAndCopySelection();
    }
    return markAndCopy(editor, rangeExpandLinewise(selection));
  }

  if (!(await isMarked(editor, selection))) {
    return markAndCopySelection();
  }

  if (rangeIsLinewise(selection)) {
    editor.selection = rangeAsSelection(
      trimWhitespace(document, selection),
      selection.isReversed,
    );
    return markAndCopySelection();
  }

  if (selection.isSingleLine) {
    await commands.executeCommand("editor.action.smartSelect.expand");
    return markAndCopySelection();
  }
  editor.selection = rangeAsSelection(
    rangeExpandLinewise(selection),
    selection.isReversed,
  );
  return markAndCopySelection();
}

async function normalPaste() {
  await commands.executeCommand("editor.action.clipboardPasteAction");
}

async function pasteAndMark(editor: TextEditor, text: string) {
  await replaceText(editor, editor.selection, text, { select: true });
  const range = editor.selection;
  await markAndCopy(editor, range);
  editor.selection = rangeAsSelection(positionAsRange(range.end));
}

async function smartPaste() {
  const editor = getActiveTextEditor();
  if (editor.selections.length > 1) {
    return normalPaste();
  }
  const text = await env.clipboard.readText();
  if (!text.endsWith("\n")) {
    return pasteAndMark(editor, text);
  }

  // selection is linewise
  const selection = editor.selection;
  if (selection.isEmpty) {
    editor.selection = rangeAsSelection(
      rangeFromPosition(
        selection.active.with(undefined /* line */, 0 /* character */),
      ),
    );
  } else if (!rangeIsLinewise(selection)) {
    expandSelectionLinewise();
  }
  return pasteAndMark(editor, text);
}

async function swapWithMark() {
  const editor = getActiveTextEditor();
  check(mark !== undefined && (await isMarkValid()), "No text marked");
  check(editor.selections.length === 1, "Multiple ranges selected");

  if (mark.editor.document === editor.document) {
    await swapRanges(
      editor,
      mark.range,
      editor.selection,
      2 /* select second range */,
    );
    return markAndCopySelection();
  }
  return undefined;
}

function invalidateMark() {
  if (mark) decorator().clear(mark.editor);
  mark = undefined;
}

// eslint-disable-next-line unicorn/no-null
@Commands.Global({ ...baseCommandsMetadata, nameInfix: null })
// eslint-disable-next-line @typescript-eslint/no-extraneous-class
export class SmartCopyCommands {
  @Commands.GlobalCommand({
    title: "Smart copy",
    keybinding: { key: "cmd+c", when: When.editorTextFocus },
  })
  static async smartCopy() {
    return smartCopy();
  }

  @Commands.GlobalCommand({
    title: "Smart paste",
    keybinding: {
      key: "cmd+v",
      when: When.and(When.editorTextFocus, When.not(When.editorReadonly)),
    },
  })
  static async smartPaste() {
    return smartPaste();
  }

  @Commands.GlobalCommand({
    title: "Swap selection and marked text",
    keybinding: {
      key: "cmd+shift+v",
      when: When.and(When.editorTextFocus, When.not(When.editorReadonly)),
    },
  })
  static async swapWithMark() {
    return swapWithMark();
  }
}

function activate(context: ExtensionContext) {
  context.subscriptions.push(
    listenWrapped(workspace.onDidChangeTextDocument, invalidateMark),
  );
}

Modules.register(activate);
