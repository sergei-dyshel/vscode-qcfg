import { str } from "@sergei-dyshel/typescript";
import { numberCompare } from "@sergei-dyshel/typescript/array";
import { assertNotNull } from "@sergei-dyshel/typescript/error";
import {
  Commands,
  getMemento,
  getStoragePath,
  Modules,
  PersistentScope,
  PersistentStringQuickPick,
  positionAsRange,
  rangeAsSelection,
  StringQuickPick,
} from "@sergei-dyshel/vscode";
import { reportAsyncErrors } from "@sergei-dyshel/vscode/error-handling";
import { openPathExternal } from "@sergei-dyshel/vscode/open-external";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ExtensionContext } from "vscode";
import { FileType, Uri, window, workspace } from "vscode";
import { configuration } from "../../library/configuration";
import { baseCommandsMetadata } from "../common";
import { logger } from "../logging";
import { mapAsync, mapSomeAsyncAndZip } from "./async";
import { documentRange } from "./documentUtils";

const BACKUP_COPIES_TO_KEEP = 100;

async function browsePersistentState(scope: PersistentScope) {
  const memento = getMemento(scope);

  const qp = new StringQuickPick(memento.keys());
  qp.options.title = `Browsing ${scope} persistent storage, press ENTER to show JSON, ESC to exit`;
  qp.options.ignoreFocusOut = true;
  await qp.showOnly(async (key: string) => {
    const activeEditor = window.activeTextEditor;
    const document =
      activeEditor?.document.isUntitled &&
      activeEditor.document.languageId === "json"
        ? activeEditor.document
        : await workspace.openTextDocument({ language: "json" });
    const data = JSON.stringify(memento.get(key), undefined, 4);
    const editor = await window.showTextDocument(document, {
      preserveFocus: true,
    });
    await editor.edit((edit) => {
      edit.replace(documentRange(document), data);
    });
    editor.selection = rangeAsSelection(
      positionAsRange(document.positionAt(0)),
    );
  });
}

function getBackupJson(scope: PersistentScope) {
  const memento = getMemento(scope);
  const json: Record<string, unknown> = {};
  for (const key of memento.keys()) json[key] = memento.get(key)!;
  return json;
}

function getBackupDir(scope: PersistentScope) {
  const DIR_NAME = "persistent-state";
  const storagePath = getStoragePath(scope);
  assertNotNull(storagePath);
  return join(storagePath, DIR_NAME);
}

/**
 * Back up the scope's persistent state to a JSON file and delete old backups.
 */
async function backupPersistentState(scope: PersistentScope) {
  const backupDir = getBackupDir(scope);
  await mkdir(backupDir, { recursive: true });
  const filename = join(backupDir, new Date().toISOString() + ".json");
  const backup = JSON.stringify(getBackupJson(scope), undefined, 4);
  await writeFile(filename, backup);

  logger.debug(`Backed up ${scope} persistent state to ${filename}`);

  // get list of all files in backup dir
  const directory = await workspace.fs.readDirectory(Uri.file(backupDir));
  const files = directory.filter(([_name, type_]) => type_ === FileType.File);

  // sort by creation time
  const filesStat = await mapSomeAsyncAndZip(
    files.map(([name, _type]) => name),
    async (name) => {
      const fullName = join(backupDir, name);
      return workspace.fs.stat(Uri.file(fullName));
    },
  );
  filesStat.sort(([_name1, stat1], [_name2, stat2]) =>
    numberCompare(stat1.ctime, stat2.ctime),
  );

  if (filesStat.length <= BACKUP_COPIES_TO_KEEP) return;

  // delete old backups
  const filesToDelete = filesStat
    .slice(0, filesStat.length - BACKUP_COPIES_TO_KEEP)
    .map(([filePath, _]) => filePath);
  await mapAsync(filesToDelete, async (filePath) =>
    workspace.fs.delete(Uri.file(join(backupDir, filePath))),
  );
  logger.debug(str`Deleted old backups ${filesToDelete}`);
}

async function restorePersistentState(scope: PersistentScope) {
  const backupDir = getBackupDir(scope);

  const selected = await window.showOpenDialog({
    defaultUri: Uri.file(backupDir),
  });

  if (!selected) return;

  const backupFile = selected[0].fsPath;
  const fileData = await readFile(backupFile);
  const data = JSON.parse(fileData.toString()) as Record<string, unknown>;

  const qp = new PersistentStringQuickPick(
    "persistent.restoreBackup." + scope,
    Object.keys(data),
  );
  qp.options.title = "Select keys to restore";
  qp.options.canSelectMany = true;
  const keys = await qp.selectMany();
  if (!keys) return;

  const memento = getMemento(scope);
  for (const key of keys) await memento.update(key, data[key]);
  logger.info(str`Restored persistent keys ${keys}`);
}

async function openStorageDirectory(scope: PersistentScope) {
  const path = getStoragePath(scope)!;
  assertNotNull(path);
  await openPathExternal(path, {
    config: configuration.general.openPathExternal,
    directory: true,
  });
}

@Commands.Global({
  ...baseCommandsMetadata,
  nameInfix: "persistent",
})
export class PersistentStateCommands {
  @Commands.GlobalCommand({ title: "Browse GLOBAL persistent state" })
  static async browseGlobal() {
    return browsePersistentState(PersistentScope.GLOBAL);
  }

  @Commands.GlobalCommand({ title: "Browse WORKSPACE persistent state" })
  static async browseWorkspace() {
    return browsePersistentState(PersistentScope.WORKSPACE);
  }

  @Commands.GlobalCommand({ title: "Backup GLOBAL persistent state" })
  static async backupGlobal() {
    return backupPersistentState(PersistentScope.GLOBAL);
  }

  @Commands.GlobalCommand({ title: "Open GLOBAL persistent storage folder" })
  static async openGlobalStorage() {
    return openStorageDirectory(PersistentScope.GLOBAL);
  }

  @Commands.GlobalCommand({ title: "Restore GLOBAL persistent state" })
  static async restoreGlobal() {
    return restorePersistentState(PersistentScope.GLOBAL);
  }
}

function activate(_context: ExtensionContext) {
  reportAsyncErrors(backupPersistentState(PersistentScope.GLOBAL));
}

Modules.register(activate);
