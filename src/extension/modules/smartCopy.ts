import { lazyValue } from "@sergei-dyshel/typescript";
import { check } from "@sergei-dyshel/typescript/error";
import {
  Commands,
  getActiveTextEditor,
  Modules,
  positionAsRange,
  rangeAsSelection,
  rangeExpandLinewise,
} from "@sergei-dyshel/vscode";
import { listen } from "@sergei-dyshel/vscode/error-handling";
import { When } from "@sergei-dyshel/vscode/when";
import type { ExtensionContext, Range, TextEditor } from "vscode";
import { commands, env, ThemeColor, workspace } from "vscode";
import { baseCommandsMetadata } from "../common";
import { RangeDecorator } from "../utils/decoration";
import { replaceText } from "./editing";
import { swapRanges } from "./textUtils";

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

async function normalPaste() {
  await commands.executeCommand("editor.action.clipboardPasteAction");
}

async function pasteAndMark(editor: TextEditor, text: string) {
  await replaceText(editor, editor.selection, text, { select: true });
  const range = editor.selection;
  await markAndCopy(editor, range);
  editor.selection = rangeAsSelection(positionAsRange(range.end));
}

function invalidateMark() {
  if (mark) decorator().clear(mark.editor);
  mark = undefined;
}

@Commands.Global({ ...baseCommandsMetadata, nameInfix: null })
export class SmartCopyCommands {
  /**
   * Improvements:
   *
   * - If selection is empty, copy entire line.
   * - Decorate copied text to be visually distinct.
   */
  @Commands.GlobalCommand({
    title: "Smart copy",
    keybinding: { key: "cmd+c", when: When.editorTextFocus },
  })
  static async smartCopy() {
    const editor = getActiveTextEditor();

    if (editor.selections.length > 1) return normalCopy();

    const document = editor.document;
    const selection = editor.selection;
    if (selection.isEmpty) {
      if (document.lineAt(selection.active.line).isEmptyOrWhitespace) {
        return;
      }

      return markAndCopy(editor, rangeExpandLinewise(selection));
    }

    return markAndCopySelection();
  }

  @Commands.GlobalCommand({
    title: "Smart paste",
    keybinding: {
      key: "cmd+v",
      when: When.and(When.editorTextFocus, When.not(When.editorReadonly)),
    },
  })
  static async smartPaste() {
    const editor = getActiveTextEditor();
    if (editor.selections.length > 1) {
      return normalPaste();
    }
    const text = await env.clipboard.readText();
    return pasteAndMark(editor, text);
  }

  @Commands.GlobalCommand({
    title: "Swap selection and marked text",
    keybinding: {
      key: "cmd+shift+v",
      when: When.and(When.editorTextFocus, When.not(When.editorReadonly)),
    },
  })
  static async swapWithMark() {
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
}

function activate(context: ExtensionContext) {
  context.subscriptions.push(
    listen(workspace.onDidChangeTextDocument, invalidateMark),
  );
}

Modules.register(activate);
