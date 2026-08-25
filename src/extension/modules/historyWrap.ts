import { BuiltinCommand, Commands } from "@sergei-dyshel/vscode";
import { When } from "@sergei-dyshel/vscode/when";
import { updateHistory } from "./history";
import { baseCommandsMetadata } from "../common";

@Commands.Global({ ...baseCommandsMetadata, nameInfix: "historyWrap" })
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
    return updateHistory(BuiltinCommand.quickOpen());
  }

  @Commands.GlobalCommand({
    title: "Quick Open Previous Editor from History",
    keybinding: {
      key: "cmd+e",
      when: When.and(When.editorTextFocus, When.not(When.inQuickOpen)),
    },
  })
  static openPreviousEditorFromHistory() {
    return updateHistory(BuiltinCommand.openPreviousEditorFromHistory());
  }

  @Commands.GlobalCommand({
    title: "Go to Symbol in File...",
    keybinding: "cmd+t",
  })
  static gotoSymbol() {
    return updateHistory(BuiltinCommand.gotoSymbol());
  }

  @Commands.GlobalCommand({
    title: "Go to Symbol in Workspace...",
    keybinding: "cmd+shift+t",
  })
  static showAllSymbols() {
    return updateHistory(BuiltinCommand.showAllSymbols());
  }
}
