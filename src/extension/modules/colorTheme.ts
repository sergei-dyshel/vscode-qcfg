import { assert } from "@sergei-dyshel/typescript/error";
import { Commands, Modules } from "@sergei-dyshel/vscode";
import {
  listen,
  reportAsyncErrors,
} from "@sergei-dyshel/vscode/error-handling";
import type { ExtensionContext } from "vscode";
import { commands, ConfigurationTarget, window, workspace } from "vscode";
import { baseCommandsMetadata } from "../common";
import { logger } from "../logging";

const SECTION = "workbench.colorTheme";
const MEMENTO_PERSIST_KEY = "qcfg.colors.persistent";
const MEMENTO_THEME_KEY = "qcfg.colors.theme";
const INVALID = "invalid_theme";

let extContext: ExtensionContext;

function isPersisted() {
  return extContext.workspaceState.get(MEMENTO_PERSIST_KEY, false);
}

async function setPersisted(value: boolean) {
  await extContext.workspaceState.update(MEMENTO_PERSIST_KEY, value);
}

function getPersistedTheme() {
  // eslint-disable-next-line @typescript-eslint/non-nullable-type-assertion-style
  return extContext.workspaceState.get(MEMENTO_THEME_KEY) as string;
}

async function setPersistedTheme(theme: string | undefined) {
  await extContext.workspaceState.update(MEMENTO_THEME_KEY, theme);
}

function getSettingsTheme(): string | undefined {
  const conf = workspace.getConfiguration();
  const val = conf.inspect(SECTION);
  if (!val) return undefined;
  if (val.workspaceValue) return val.workspaceValue as string;
  return undefined;
}

async function setSettingsTheme(theme: string | undefined) {
  const conf = workspace.getConfiguration();
  await conf.update(SECTION, theme, ConfigurationTarget.Workspace);
}

async function onConfigurationChanged() {
  if (!isPersisted()) return;
  const settingsTheme = getSettingsTheme();
  const persistedTheme = getPersistedTheme();
  if (persistedTheme === settingsTheme) return;
  logger.warn(
    `Workspace theme changed to "${settingsTheme}", reverting to persisted "${persistedTheme}"`,
  );
  await setSettingsTheme(persistedTheme);
}

@Commands.Global({
  ...baseCommandsMetadata,
  nameInfix: "colors",
})
export class ColorThemeCommands {
  @Commands.GlobalCommand({ title: "Select workspace color theme" })
  static async select() {
    await setPersisted(false);
    await window.showWarningMessage(
      "Clearing workspace theme, persist explicitly again after you choose",
    );
    await setSettingsTheme(INVALID);
    assert(
      getSettingsTheme() === INVALID,
      "Changed config file was not refreshed - symlinked workspace file?",
    );
    await commands.executeCommand("workbench.action.selectTheme");
  }

  @Commands.GlobalCommand({ title: "Persist workspace color theme" })
  static async persist() {
    if (isPersisted()) {
      await window.showWarningMessage("Already persisted");
    }
    const settingsTheme = getSettingsTheme();
    assert(
      settingsTheme !== INVALID && settingsTheme !== undefined,
      "Workspace theme is not set",
    );
    await setPersisted(true);
    await setPersistedTheme(settingsTheme);
  }

  @Commands.GlobalCommand({ title: "Clear workspace color theme" })
  static async clear() {
    await setSettingsTheme(undefined);
    await setPersisted(false);
    await setPersistedTheme(undefined);
  }
}

function activate(context: ExtensionContext) {
  extContext = context;
  reportAsyncErrors(onConfigurationChanged());
  context.subscriptions.push(
    listen(workspace.onDidChangeConfiguration, onConfigurationChanged),
  );
}

Modules.register(activate);
