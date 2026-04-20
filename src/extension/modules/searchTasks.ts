import { NonCriticalError } from "@sergei-dyshel/typescript/error";
import { Commands, getActiveTextEditor } from "@sergei-dyshel/vscode";
import { When } from "@sergei-dyshel/vscode/when";
import type { ExtensionContext } from "vscode";
import { Config } from "../../library/config";
import { baseCommandsMetadata } from "../common";
import { Modules } from "./module";
import { runTask } from "./tasks";
import { getCursorWordContext } from "./utils";

async function searchWordUnderCursor(allFolders: boolean) {
  if (!getCursorWordContext()) {
    throw new NonCriticalError("The cursor is not on word");
  }
  return runTask(
    "search_word",
    {
      type: Config.Tasks.TaskType.SEARCH,
      // eslint-disable-next-line no-template-curly-in-string
      searchTitle: 'Word "${cursorWord}"',
      // eslint-disable-next-line no-template-curly-in-string
      query: "${cursorWord}",
      flags: [Config.Tasks.Flag.CASE, Config.Tasks.Flag.WORD],
    },
    { folder: allFolders ? "all" : undefined },
  );
}

async function searchSelectedText(allFolders: boolean) {
  if (getActiveTextEditor().selection.isEmpty) {
    throw new NonCriticalError("No text selected");
  }
  return runTask(
    "search_selection",
    {
      type: Config.Tasks.TaskType.SEARCH,
      // eslint-disable-next-line no-template-curly-in-string
      searchTitle: 'Selected text "${selectedText}"',
      // eslint-disable-next-line no-template-curly-in-string
      query: "${selectedText}",
      flags: [Config.Tasks.Flag.CASE],
    },
    { folder: allFolders ? "all" : undefined },
  );
}

@Commands.Global({ ...baseCommandsMetadata, nameInfix: "search" })
// eslint-disable-next-line @typescript-eslint/no-extraneous-class
export class SearchTasksCommands {
  @Commands.GlobalCommand({
    title: "Search word under cursor (CURRENT workspace folder only)",
    keybinding: {
      key: "alt+shift+r",
      when: When.and(When.editorTextFocus, When.not(When.editorHasSelection)),
    },
  })
  static async word() {
    return searchWordUnderCursor(false);
  }

  @Commands.GlobalCommand({
    title: "Search word under cursor (ALL workspace folders)",
    nameSuffix: "word.allFolders",
    keybinding: {
      key: "alt+r",
      when: When.and(When.editorTextFocus, When.not(When.editorHasSelection)),
    },
  })
  static async wordAllFolders() {
    return searchWordUnderCursor(true);
  }

  @Commands.GlobalCommand({
    title: "Search selected text (CURRENT workspace folder only)",
    keybinding: {
      key: "alt+r",
      when: When.and(When.editorTextFocus, When.editorHasSelection),
    },
  })
  static async selectedText() {
    return searchSelectedText(false);
  }

  @Commands.GlobalCommand({
    title: "Search selected text (ALL workspace folders)",
    nameSuffix: "selectedText.allFolders",
    keybinding: {
      key: "alt+shift+r",
      when: When.and(When.editorTextFocus, When.editorHasSelection),
    },
  })
  static async selectedTextAllFolders() {
    return searchSelectedText(true);
  }
}

// eslint-disable-next-line @typescript-eslint/no-empty-function
function activate(_context: ExtensionContext) {}

Modules.register(activate);
