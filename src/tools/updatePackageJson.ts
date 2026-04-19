import { defaultCompare } from "@sergei-dyshel/typescript/array";
import { JsoncEditor } from "@sergei-dyshel/typescript";
import { sortObjectKeys } from "@sergei-dyshel/typescript/object";
import type { ExtensionPackageJson } from "@sergei-dyshel/vscode";
import { readFileSync, writeFileSync } from "node:fs";
import { globSync } from "@sergei-dyshel/node/filesystem";
import { generateCommands } from "./generateCommands";
import { generateConfig } from "./generateConfig";
import { generateMacTermBindings } from "./generateMacTermBindings";
import { generateRelativeJumps } from "./generateRelativeJumps";

const PACKAGE_JSON = "package.json";

function main() {
  const commands: ExtensionPackageJson.Command[] = [];
  const keybindings: ExtensionPackageJson.KeyBinding[] = [];
  const menus: ExtensionPackageJson.Menus = {};
  let configuration: Record<string, unknown> = {};

  const manifests: ExtensionPackageJson.Manifest[] = [];

  for (const file of globSync("package/*.json")) {
    const jsonText = readFileSync(file).toString();
    const json = JSON.parse(jsonText) as ExtensionPackageJson.Manifest;
    if (!json.contributes) {
      throw new Error(`No contribution points in ${file}`);
    }
    for (const key of Object.keys(json.contributes)) {
      if (
        !["keybindings", "commands", "configuration", "menus"].includes(key)
      ) {
        throw new Error(`Unexpected contribution point "${key}" in ${file}`);
      }
    }
    manifests.push(json);
  }

  manifests.push(
    generateCommands(),
    generateConfig(),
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
    if (json.contributes?.configuration) {
      Object.assign(configuration, json.contributes.configuration.properties);
    }
    if (json.contributes?.menus) {
      for (const [menu, items] of Object.entries(json.contributes.menus)) {
        if (!(menu in menus)) menus[menu] = [];
        menus[menu].push(...items);
      }
    }
  }

  commands.sort((cmd1, cmd2) => defaultCompare(cmd1.command, cmd2.command));
  keybindings.sort((kb1, kb2) => defaultCompare(kb1.key, kb2.key));
  keybindings.sort((kb1, kb2) => defaultCompare(kb1.command, kb2.command));
  configuration = Object.fromEntries(
    Object.entries(configuration).sort((e1, e2) =>
      defaultCompare(e1[0], e2[0]),
    ),
  );

  const oldText = readFileSync(PACKAGE_JSON).toString();

  const editor = new JsoncEditor(oldText);
  editor.options.formattingOptions = {
    tabSize: 2,
    insertSpaces: true,
  };

  editor.modify(["contributes", "commands"], commands);
  editor.modify(["contributes", "keybindings"], keybindings);
  editor.modify(["contributes", "menus"], sortObjectKeys(menus));
  editor.modify(["contributes", "configuration", "properties"], configuration);

  writeFileSync(PACKAGE_JSON, editor.text);

  const oldJson = JSON.parse(oldText) as ExtensionPackageJson.Manifest;
  const newJson = JSON.parse(editor.text) as ExtensionPackageJson.Manifest;
  console.log(
    "Number of commands changed from",
    oldJson.contributes!.commands!.length,
    "to",
    newJson.contributes!.commands!.length,
  );
  console.log(
    "Number of keybindings changed from",
    oldJson.contributes!.keybindings!.length,
    "to",
    newJson.contributes!.keybindings!.length,
  );
  console.log(
    "Number of configuration properties changed from",
    Object.keys(oldJson.contributes!.configuration!.properties).length,
    "to",
    Object.keys(newJson.contributes!.configuration!.properties).length,
  );
}

// eslint-disable-next-line unicorn/prefer-top-level-await
main();
