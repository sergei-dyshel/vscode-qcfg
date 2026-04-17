import { Commands } from "@sergei-dyshel/vscode";
import * as builtinCommands from "@sergei-dyshel/vscode/builtin-commands";
import { When } from "@sergei-dyshel/vscode/when";
import { updateHistory } from "./history";
import { baseCommandsMetadata } from "../common";

@Commands.Global({ ...baseCommandsMetadata, nameInfix: "historyWrap" })
// eslint-disable-next-line @typescript-eslint/no-extraneous-class
export class HistoryWrapCommands {
  @Commands.GlobalCommand({
    title: "Go to file...",
    keybinding: {
      key: "cmd+enter",
      when: When.and(
        When.not(When.referenceSearchTreeFocused),
        When.not(When.searchViewletFocus),
        When.not(When.commentEditorFocused),
      ),
    },
  })
  static quickOpen() {
    return updateHistory(builtinCommands.quickOpen());
  }

  @Commands.GlobalCommand({
    title: "Quick Open Previous Editor from History",
    keybinding: {
      key: "cmd+e",
      when: When.and(When.editorTextFocus, When.not(When.inQuickOpen)),
    },
  })
  static openPreviousEditorFromHistory() {
    return updateHistory(builtinCommands.openPreviousEditorFromHistory());
  }

  @Commands.GlobalCommand({
    title: "Go to Symbol in File...",
    keybinding: "cmd+t",
  })
  static gotoSymbol() {
    return updateHistory(builtinCommands.gotoSymbol());
  }

  @Commands.GlobalCommand({
    title: "Go to Symbol in Workspace...",
    keybinding: "cmd+shift+t",
  })
  static showAllSymbols() {
    return updateHistory(builtinCommands.showAllSymbols());
  }
}
