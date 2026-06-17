import { configureLogging } from "@sergei-dyshel/node/logging";
import { defaultCompare } from "@sergei-dyshel/typescript/array";
import { assert } from "@sergei-dyshel/typescript/error";
import { ExtensionPackageJson } from "@sergei-dyshel/vscode";
import { generateConfigurationManifest } from "../library/configuration";
import { generateCommands } from "./generateCommands";
import { generateMacTermBindings } from "./generateMacTermBindings";
import { generateRelativeJumps } from "./generateRelativeJumps";

const PACKAGE_JSON = "package.json";

async function main() {
  await configureLogging();

  const commands: ExtensionPackageJson.Command[] = [];
  const keybindings: ExtensionPackageJson.KeyBinding[] = [];
  const menus: ExtensionPackageJson.Menus = {};
  const configuration: ExtensionPackageJson.Configuration[] =
    generateConfigurationManifest();

  const manifests: ExtensionPackageJson.Manifest[] = [];

  manifests.push(
    generateCommands(),
    generateMacTermBindings(),
    generateRelativeJumps(),
  );

  for (const json of manifests) {
    if (json.contributes?.commands) {
      commands.push(...json.contributes.commands);
    }
    if (json.contributes?.keybindings) {
      keybindings.push(...json.contributes.keybindings);
    }
    if (json.contributes?.menus) {
      for (const [menu, items] of Object.entries(json.contributes.menus)) {
        if (!(menu in menus)) menus[menu] = [];
        menus[menu].push(...items);
      }
    }

    assert(json.contributes?.configuration === undefined);
  }

  commands.sort((cmd1, cmd2) => defaultCompare(cmd1.command, cmd2.command));
  keybindings.sort((kb1, kb2) => defaultCompare(kb1.key, kb2.key));
  keybindings.sort((kb1, kb2) => defaultCompare(kb1.command, kb2.command));

  const packageJson = new ExtensionPackageJson(PACKAGE_JSON);

  packageJson.modify({
    contributes: { commands, keybindings, menus, configuration },
  });

  packageJson.writeIfNeeded();
}

await main();
