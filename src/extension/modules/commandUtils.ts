import type { ExtensionContext } from "vscode";
import { NonCriticalError } from "@sergei-dyshel/typescript/error";
import { registerSyncCommandWrapped } from "./exception";
import { Modules } from "./module";

function emptyCommand() {
  throw new NonCriticalError("This keybinding does nothing");
}

function activate(extContext: ExtensionContext) {
  extContext.subscriptions.push(
    registerSyncCommandWrapped("qcfg.emptyCommand", emptyCommand),
  );
}
Modules.register(activate);
