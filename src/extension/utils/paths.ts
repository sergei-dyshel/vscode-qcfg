import type { WorkspaceFolder } from "vscode";
import { resolve } from "node:path";
import { extensionContext } from "./extensionContext";

function getUserDir() {
  // taken from https://github.com/shanalikhan/code-settings-sync/blob/master/src/environmentPath.ts
  return resolve(
    extensionContext().globalStorageUri.fsPath,
    "..",
    "..",
    "..",
    "User",
  );
}

export function getGlobalSettingsPath() {
  return resolve(getUserDir(), SETTINGS_JSON);
}

export function getFolderSettingsPath(folder: WorkspaceFolder) {
  return resolve(folder.uri.fsPath, ".vscode", SETTINGS_JSON);
}

const SETTINGS_JSON = "settings.json";
