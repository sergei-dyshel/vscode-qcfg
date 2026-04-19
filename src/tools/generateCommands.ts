/* eslint-disable unicorn/prefer-top-level-await */
import { Commands } from "@sergei-dyshel/vscode";
import type { ExtensionPackageJson } from "@sergei-dyshel/vscode";

import "../extension/allModules";

export function generateCommands(): ExtensionPackageJson.Manifest {
  const { commands, keybindings, menus } = Commands.generatePackageJson();
  return {
    contributes: {
      commands,
      keybindings,
      menus,
    },
  };
}
