import { NonCriticalError } from "@sergei-dyshel/typescript/error";
import { Commands, getActiveTextEditor } from "@sergei-dyshel/vscode";
import { When } from "@sergei-dyshel/vscode/when";
import { Configuration } from "../../library/configuration";
import { baseCommandsMetadata } from "../common";
import { runTask } from "./tasks";
import { getCursorWordContext } from "./utils";

async function searchWordUnderCursor(allFolders: boolean) {
  if (!getCursorWordContext()) {
    throw new NonCriticalError("The cursor is not on word");
  }
  return runTask(
    "search_word",
    {
      type: Configuration.Tasks.TaskType.SEARCH,

      searchTitle: 'Word "${cursorWord}"',

      query: "${cursorWord}",
      flags: [Configuration.Tasks.Flag.CASE, Configuration.Tasks.Flag.WORD],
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
      type: Configuration.Tasks.TaskType.SEARCH,

      searchTitle: 'Selected text "${selectedText}"',

      query: "${selectedText}",
      flags: [Configuration.Tasks.Flag.CASE],
    },
    { folder: allFolders ? "all" : undefined },
  );
}

@Commands.Global({ ...baseCommandsMetadata, nameInfix: "search" })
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
