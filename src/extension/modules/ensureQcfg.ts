import { reportAsyncErrors } from "@sergei-dyshel/vscode/error-handling";
import type { ExtensionContext } from "vscode";
import { commands } from "vscode";
import { logger } from "../logging";
import { MessageDialog } from "../utils/messageDialog";
import { Modules } from "@sergei-dyshel/vscode";

async function run() {
  const ans = await MessageDialog.showModal(
    MessageDialog.ERROR,
    "VScode is running not inside QCFG environment. Exit?",
    ["yes", "no"] as const,
  );
  if (ans === "yes") {
    await commands.executeCommand("workbench.action.quit");
  }
}

function activate(_: ExtensionContext) {
  if (process.env["QCFG_ROOT"]) {
    logger.info(`QCFG_ROOT = ${process.env["QCFG_ROOT"]}`);
  } else {
    reportAsyncErrors(run());
  }
}

Modules.register(activate);
