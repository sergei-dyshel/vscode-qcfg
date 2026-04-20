import { Commands } from "@sergei-dyshel/vscode";
import type {
  ExtensionContext,
  StatusBarItem,
  TextDocumentChangeEvent,
} from "vscode";
import { window, workspace } from "vscode";
import { baseCommandsMetadata } from "../common";
import { MessageDialog } from "../utils/messageDialog";
import { handleAsyncStd, listenWrapped } from "./exception";
import { Modules } from "./module";

const MEMENTO_KEY = "qcfgIsReadOnly";

let status: StatusBarItem;
let context: ExtensionContext;

function getState(): boolean {
  return context.workspaceState.get<boolean>(MEMENTO_KEY, false);
}

async function setState(state: boolean) {
  await context.workspaceState.update(MEMENTO_KEY, state);
}

async function toggle() {
  await setState(!getState());
  updateStatus();
}

function updateStatus() {
  if (getState()) status.show();
  else status.hide();
}

function onDidChangeTextDocument(_: TextDocumentChangeEvent) {
  if (!getState()) return;

  handleAsyncStd(
    MessageDialog.showModal(
      MessageDialog.ERROR,
      "Current workspace is marked as READ-ONLY",
      [],
    ),
  );
}

// eslint-disable-next-line unicorn/no-null
@Commands.Global({ ...baseCommandsMetadata, nameInfix: null })
// eslint-disable-next-line @typescript-eslint/no-extraneous-class
export class ReadOnlyCommands {
  @Commands.GlobalCommand({ title: "Toggle workspace READ-ONLY" })
  static async toggleReadOnly() {
    return toggle();
  }
}

function activate(extContext: ExtensionContext) {
  context = extContext;
  status = window.createStatusBarItem();
  status.color = "red";
  status.text = "$(circle-slash)$(circle-slash)$(circle-slash)";
  updateStatus();

  context.subscriptions.push(
    listenWrapped(workspace.onDidChangeTextDocument, onDidChangeTextDocument),
  );
}

Modules.register(activate);
