// must be imported first
import "./modules/logging";

import { env, type ExtensionContext as VscodeExtensionContext } from "vscode";
import { logger } from "../library/logging";
import * as nodejs from "../library/nodejs";
import { str } from "@sergei-dyshel/typescript";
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
import { newLogger, setupLogging } from "./logging";

export async function activate(context: VscodeExtensionContext) {
  setupLogging();
  newLogger.info("Extension activating");

  setExtensionContext(context);
  ExtensionContext.set(context);
  await ProposedApi.detectStandard();

  await TreeSitter.init(
    nodejs.path.join(context.extensionPath, "tree-sitter"),
    nodejs.path.join(context.extensionPath, "tree-sitter"),
  );

  await Modules.activateAll(context);
  context.subscriptions.push(...registerAllCommands());

  logger.info(str`Activated ${Modules.fileNames()}`);

  logger.info(`Extension path ${context.extensionPath}`);

  logger.info(`Global storage path ${context.globalStorageUri.fsPath}`);
  if (context.storageUri)
    logger.info(`Workspace storage path ${context.storageUri.fsPath}`);

  const envInfo = pick(
    env,
    "appHost",
    "appName",
    "appRoot",
    "machineId",
    "sessionId",
    "remoteName",
    "uiKind",
    "remoteAuthority",
  );
  logger.info(str`Extension environment ${envInfo}`);

  await ExtensionUpdateChecker.register({ allowInDevelopmentMode: false });

  // history.activate(context);
}

// this method is called when your extension is deactivated
export async function deactivate() {
  await Modules.deactivateAll();
}
