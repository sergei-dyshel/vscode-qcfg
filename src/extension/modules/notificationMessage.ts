import { Message } from "@sergei-dyshel/vscode";
import type { ExtensionContext } from "vscode";
import { commands } from "vscode";
import { Modules } from "@sergei-dyshel/vscode";

function activate(context: ExtensionContext) {
  context.subscriptions.push(
    commands.registerCommand("qcfg.notification.demo", () => {
      Message.short("Demo message");
    }),
  );
}

Modules.register(activate);
