import { exists } from "@sergei-dyshel/node/filesystem";
import { str } from "@sergei-dyshel/typescript";
import type { ExtensionPackageJson } from "@sergei-dyshel/vscode";
import { Modules } from "@sergei-dyshel/vscode";
import { reportAsyncErrors } from "@sergei-dyshel/vscode/error-handling";
import { join } from "node:path";
import * as vscode from "vscode";
import { logger } from "../logging";
import { parseJsonFileAsync } from "./json";

const readyEmitter = new vscode.EventEmitter<void>();

export const colorThemeFiles: Record<string, string | undefined> = {};

export function getLanguageConfig(
  id: string,
): vscode.LanguageConfiguration | undefined {
  return langConfigs[id];
}

export function availableLanguageConfigs(): string[] {
  return Object.keys(langConfigs);
}

/**
 * Fires after {@link fetchLangConfigs} finishes populating language configs and
 * color theme files.
 */
export const onLangConfigsReady: vscode.Event<void> = readyEmitter.event;

// PRIVATE

/* TODO: move extension parsing to separate file */
const langConfigs: Record<string, vscode.LanguageConfiguration | undefined> =
  {};

async function fetchLangConfigs() {
  for (const ext of vscode.extensions.all) {
    const json = ext.packageJSON as ExtensionPackageJson.Manifest;
    // All vscode default extensions ids starts with "vscode."
    if (!json.contributes) continue;
    for (const themeData of json.contributes.themes ?? []) {
      const label = themeData.label!;
      const fullPath = join(ext.extensionPath, themeData.path);
      if (!(await exists(fullPath))) continue;
      colorThemeFiles[label] = fullPath;
    }
    if (json.contributes.languages) {
      logger.debug(
        `Extension ${json.name} contributes languages`,
        json.contributes.languages,
      );
    }
    for (const langData of json.contributes.languages ?? []) {
      const langId: string = langData.id;
      if (!langData.configuration) {
        continue;
      }
      const langFilePath = join(ext.extensionPath, langData.configuration);
      if (!(await exists(langFilePath))) {
        logger.debug(`Language config file does not exist: ${langFilePath}`);
        continue;
      }
      const langConfig = (await parseJsonFileAsync(
        langFilePath,
      )) as vscode.LanguageConfiguration;
      logger.debug(`Loaded language config for ${langId} from ${langFilePath}`);
      langConfigs[langId] = langConfig;
    }
  }

  // for some reason """ is configured is block comment
  if (langConfigs["python"]?.comments) {
    langConfigs["python"].comments.blockComment = undefined;
  }

  logger.info(str`Got language configs for ${Object.keys(langConfigs)}`);
  logger.info(str`Found color theme files for ${Object.keys(colorThemeFiles)}`);
  readyEmitter.fire();
}

function activate(_: vscode.ExtensionContext) {
  reportAsyncErrors(fetchLangConfigs());
}

Modules.register(activate);
