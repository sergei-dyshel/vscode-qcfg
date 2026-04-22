import { Commands } from "@sergei-dyshel/vscode";
import { listen } from "@sergei-dyshel/vscode/error-handling";
import type { ExtensionContext, TextEditor, ViewColumn } from "vscode";
import { commands, window } from "vscode";
import { configuration } from "../../library/config";
import { baseCommandsMetadata } from "../common";
import { logger } from "../logging";
import { Modules } from "./module";

const config = configuration.autoResize;

let featureEnabled: boolean | undefined;
let prevActiveViewColumn: ViewColumn | undefined;

async function evenEditorWidths() {
  return commands.executeCommand("workbench.action.evenEditorWidths");
}

async function updateEnabled(enabled?: boolean) {
  if (enabled === undefined) enabled = config.enabled.get();
  if (featureEnabled !== !!enabled) {
    featureEnabled = !!enabled;
    logger.info(`Auto-resize ${featureEnabled ? "enabled" : "disabled"}`);
  }
  await (featureEnabled ? doAutoResize() : evenEditorWidths());
}

async function doAutoResize() {
  if (featureEnabled && window.tabGroups.all.length === 2) {
    await evenEditorWidths();
    for (let i = 0; i < config.steps.get(); i++)
      await commands.executeCommand("workbench.action.increaseViewWidth");
  }
}

async function onDidChangeActiveTextEditor(editor?: TextEditor) {
  // need to check previous active editor because of the flow:
  // - view column X active
  // - click on another file/symbol in explorer
  // - view column X (last one used) is activated again
  // - we don't want to resize in this case
  if (editor?.viewColumn) {
    const oldPrev = prevActiveViewColumn;
    prevActiveViewColumn = editor.viewColumn;
    if (editor.viewColumn !== oldPrev) return doAutoResize();
  }
}

@Commands.Global({ ...baseCommandsMetadata, nameInfix: "autoResize" })
export class AutoResizeCommands {
  @Commands.GlobalCommand({ title: "Toggle auto-resize" })
  static async toggle() {
    return updateEnabled(!featureEnabled);
  }
}

function activate(context: ExtensionContext) {
  context.subscriptions.push(
    listen(window.onDidChangeActiveTextEditor, onDidChangeActiveTextEditor),
    config.enabled.onDidChange(updateEnabled),
    config.steps.onDidChange(() => updateEnabled()),
  );
}

Modules.register(activate);
