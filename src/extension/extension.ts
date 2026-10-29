import { str } from "@sergei-dyshel/typescript";
import { join } from "node:path";
import { env, type ExtensionContext as VscodeExtensionContext } from "vscode";
import { TreeSitter } from "../library/treeSitter";
import { setExtensionContext } from "./utils/extensionContext";

import { installSourceMapSupport } from "@sergei-dyshel/node/callsites";
import { pick } from "@sergei-dyshel/typescript/object";
import {
  Commands,
  ExtensionContext,
  ExtensionUpdateChecker,
  Modules,
  ProposedApi,
} from "@sergei-dyshel/vscode";
import { reportAsyncErrors } from "@sergei-dyshel/vscode/error-handling";
import "./allModules";
import { logger, setupLogging } from "./logging";

installSourceMapSupport();

export async function activate(context: VscodeExtensionContext) {
  setExtensionContext(context);
  ExtensionContext.set(context);
  await setupLogging();
  logger.info("Extension activating");
  await ProposedApi.detectStandard();

  await TreeSitter.init(
    join(context.extensionPath, "tree-sitter"),
    join(context.extensionPath, "tree-sitter"),
  );

  await Modules.activateAll(context);
  Commands.register();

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

  // run async to save on activation time
  reportAsyncErrors(
    ExtensionUpdateChecker.register({ allowInDevelopmentMode: false }),
  );

  // history.activate(context);
}

// this method is called when your extension is deactivated
export async function deactivate() {
  await Modules.deactivateAll();
}
