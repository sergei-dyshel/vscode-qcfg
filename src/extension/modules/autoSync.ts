import { Commands, Modules } from "@sergei-dyshel/vscode";
import { relative } from "node:path";
import { setTimeout } from "node:timers/promises";
import type { ExtensionContext, StatusBarItem } from "vscode";
import { window } from "vscode";
import { configuration } from "../../library/configuration";
import { baseCommandsMetadata } from "../common";
import { logger } from "../logging";
import { setStatusBarErrorBackground } from "../utils/statusBar";
import { sendDidSaveToLangClients } from "./langClient";
import * as saveAll from "./saveAll";
import * as subprocess from "./subprocess";

const config = configuration.autoSync;

enum State {
  OFF,
  ON,
  ERROR,
}

let state = State.OFF;

let status: StatusBarItem;

function setStatusBar() {
  let stateStr = "";
  switch (state) {
    case State.ON:
      stateStr = "on";
      status.color = "yellow";
      break;
    case State.OFF:
      stateStr = "off";
      status.color = undefined;
      break;
    case State.ERROR:
      stateStr = "error";
      status.color = "red";
      break;
  }
  status.text = "AutoSync: " + stateStr;
  status.backgroundColor = undefined;
  status.show();
}

@Commands.Global({ ...baseCommandsMetadata, nameInfix: "autoSync" })
export class AutoSyncCommands {
  @Commands.GlobalCommand({ title: "AutoSync toggle" })
  static toggle() {
    state = state === State.OFF ? State.ON : State.OFF;
    setStatusBar();
  }
}

/**
 * Sync the documents saved in a folder by running the configured command.
 */
async function onSaveAll(docs: saveAll.DocumentsInFolder) {
  if (state === State.OFF) return;

  const command = config.command.get();

  if (!command) return;

  const folder = docs.folder.uri.fsPath;

  const docPaths = docs.documents.map((doc) => relative(folder, doc.fileName));
  logger.debug(
    `Auto syncing ${docPaths} in ${docs.folder.name} (under ${folder})`,
  );

  const paths = docPaths.join(" ");
  const cmd = command.includes("{}")
    ? command.replaceAll("{}", () => paths)
    : `${command} ${paths}`;
  logger.debug(`Running ${cmd}`);
  try {
    setStatusBarErrorBackground(status);
    status.text += " (syncing)";
    await subprocess.executeSubprocess(cmd, { cwd: folder });
    if (state === State.ERROR) {
      state = State.ON;
    }
  } catch (err: unknown) {
    const error = err as subprocess.ExecResult;
    if (state !== State.ERROR) {
      await window.showErrorMessage(
        `autoSync failed with ${error.code}, ${error.signal} stdout: ${error.stdout} stderr: ${error.stderr}`,
      );
      state = State.ERROR;
    }
    return;
  } finally {
    setStatusBar();
  }
  if (!configuration.langClient.remote.get()) return;
  logger.debug("Waiting before sending didSave to clients");
  await setTimeout(500);
  for (const doc of docs.documents) sendDidSaveToLangClients(doc);
}

function activate(context: ExtensionContext) {
  status = window.createStatusBarItem();
  status.command = "qcfg.autoSync.toggle";

  context.subscriptions.push(
    config.enabled.onDidChange(
      (value) => {
        state = value ? State.ON : State.OFF;
        setStatusBar();
      },
      { initial: true },
    ),
    saveAll.onEvent(onSaveAll),
  );
}

Modules.register(activate);
