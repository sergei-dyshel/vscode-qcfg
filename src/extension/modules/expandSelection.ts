import { Commands, getActiveTextEditor } from "@sergei-dyshel/vscode";
import { When } from "@sergei-dyshel/vscode/when";
import type { ExtensionContext } from "vscode";
import { commands } from "vscode";
import { baseCommandsMetadata } from "../common";
import { Modules } from "./module";
import { trimBrackets, trimWhitespace } from "./textUtils";

async function smartSelectExpand() {
  return commands.executeCommand("editor.action.smartSelect.expand");
}

async function smartSelectShrink() {
  return commands.executeCommand("editor.action.smartSelect.shrink");
}

async function expandFaster() {
  const editor = getActiveTextEditor();
  const document = editor.document;
  const selection = editor.selection;
  await smartSelectExpand();
  const selection1 = editor.selection;
  if (selection1.isEqual(selection)) return;
  await smartSelectExpand();
  const selection2 = editor.selection;
  if (
    selection2.isEqual(selection1) ||
    trimBrackets(document, selection2).isEqual(selection1) ||
    trimWhitespace(document, selection1).isEqual(selection)
  ) {
    return;
  }
  await smartSelectShrink();
}

async function shrinkFaster() {
  const editor = getActiveTextEditor();
  const { document, selection } = editor;
  await smartSelectShrink();
  const selection1 = selection;
  if (
    selection1.isEqual(selection) ||
    trimBrackets(document, selection).isEqual(selection1)
  )
    await smartSelectShrink();
}

// eslint-disable-next-line unicorn/no-null
@Commands.Global({ ...baseCommandsMetadata, nameInfix: null })
// eslint-disable-next-line @typescript-eslint/no-extraneous-class
export class ExpandSelectionCommands {
  @Commands.GlobalCommand({
    title: "Expand selection faster",
    keybinding: { key: "cmd+alt+j", when: When.editorTextFocus },
  })
  static async expandSelectionFaster() {
    return expandFaster();
  }

  @Commands.GlobalCommand({
    title: "Shrink selection faster",
    keybinding: { key: "cmd+alt+shift+j", when: When.editorTextFocus },
  })
  static async shrinkSelectionFaster() {
    return shrinkFaster();
  }
}

// eslint-disable-next-line @typescript-eslint/no-empty-function
function activate(_extContext: ExtensionContext) {}

Modules.register(activate);
