import type { ExtensionPackageJson } from "@sergei-dyshel/vscode";
import { Commands } from "@sergei-dyshel/vscode";
import { EditingGlobalCommands } from "../extension/modules/editing";

const START_LINE = 5;
const END_LINE = START_LINE * 10;

/**
 * Generate the keybindings that jump a given number of lines down or up.
 */
export function generateRelativeJumps() {
  const commandName = Commands.getCommandMetadata(
    EditingGlobalCommands.gotoLineRelative,
  ).name;
  const keybindings: ExtensionPackageJson.KeyBinding[] = [];

  function createKey(
    num: number,
    mod: "ctrl" | "alt",
    macMod: "cmd" | "alt",
  ): ExtensionPackageJson.Key[] {
    if (num < 10) {
      return [{ key: `${mod}+${num}`, mac: `${macMod}+${num}` }];
    }
    const digit1 = Math.floor(num / 10);
    const digit2 = num % 10;
    return [
      {
        key: `${mod}+${digit1} ${mod}+${digit2}`,
        mac: `${macMod}+${digit1} ${macMod}+${digit2}`,
      },
      {
        key: `${mod}+${digit1} ${digit2}`,
        mac: `${macMod}+${digit1} ${digit2}`,
      },
    ];
  }

  for (let i = START_LINE; i < END_LINE; ++i) {
    for (const key of createKey(i, "ctrl", "cmd"))
      keybindings.push({
        ...key,
        command: commandName,
        args: i,
      });
    for (const key of createKey(i, "alt", "alt"))
      keybindings.push({
        ...key,
        command: commandName,
        args: -i,
      });
  }

  const json: ExtensionPackageJson.Manifest = {
    contributes: { keybindings },
  };

  return json;
}
