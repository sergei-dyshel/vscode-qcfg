// must be imported first
import "./modules/logging";

import { env, type ExtensionContext as VscodeExtensionContext } from "vscode";
import { log } from "../library/logging";
import * as nodejs from "../library/nodejs";
import { stringify as str } from "../library/stringify";
import { TreeSitter } from "../library/treeSitter";
import { Modules } from "./modules/module";
import { registerAllCommands } from "./utils/commands";
import { setExtensionContext } from "./utils/extensionContext";

import { pick } from "@sergei-dyshel/typescript/object";
import {
  ExtensionContext,
  ExtensionUpdateChecker,
  ProposedApi,
} from "@sergei-dyshel/vscode";
import "./allModules";
import { logger, setupLogging } from "./logging";

export async function activate(context: VscodeExtensionContext) {
  setupLogging();
  logger.info("Extension activating");

  setExtensionContext(context);
  ExtensionContext.set(context);
  await ProposedApi.detectStandard();

  await TreeSitter.init(
    nodejs.path.join(context.extensionPath, "tree-sitter"),
    nodejs.path.join(context.extensionPath, "tree-sitter"),
  );

  await Modules.activateAll(context);
  context.subscriptions.push(...registerAllCommands());

  log.info(`Activated ${str(Modules.fileNames())}`);

  log.info("Extension path", context.extensionPath);

  log.info("Global storage path", context.globalStorageUri.fsPath);
  if (context.storageUri)
    log.info("Workspace storage path", context.storageUri.fsPath);

  log.info(
    "Extension environment",
    pick(
      env,
      "appHost",
      "appName",
      "appRoot",
      "machineId",
      "sessionId",
      "remoteName",
      "uiKind",
      "remoteAuthority",
    ),
  );

  await ExtensionUpdateChecker.register({ allowInDevelopmentMode: false });

  // history.activate(context);
}

// this method is called when your extension is deactivated
export async function deactivate() {
  await Modules.deactivateAll();
}
