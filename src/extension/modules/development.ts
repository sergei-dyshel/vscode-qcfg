import { pick } from "@sergei-dyshel/typescript/object";
import { Extensions } from "@sergei-dyshel/vscode";
import { openDeveloperTools } from "@sergei-dyshel/vscode/builtin-commands";
import type { ExtensionContext } from "vscode";
import { window } from "vscode";
import { logger } from "../logging";
import { str } from "@sergei-dyshel/typescript";
import { registerCommandWrapped } from "./exception";
import { showLogChannel } from "@sergei-dyshel/vscode";
import { Modules } from "./module";

async function dumpContext() {
  console.log(
    pick(window, "activeTextEditor", "tabGroups", "visibleTextEditors"),
  );
  await openDeveloperTools();
}

async function dumpExtensions() {
  const installedExtensions = await Extensions.listInstalled();
  for (const { id, extensionPath, version, time } of installedExtensions) {
    const info = { id, extensionPath, version, time };
    logger.info(str`Extension: ${info}`);
  }
  showLogChannel();
}

function activate(context: ExtensionContext) {
  context.subscriptions.push(
    registerCommandWrapped("qcfg.dumpContext", dumpContext),
    registerCommandWrapped("qcfg.dumpExtensions", dumpExtensions),
  );
}

Modules.register(activate);
