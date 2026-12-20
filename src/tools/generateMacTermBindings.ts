import type { ExtensionPackageJson } from "@sergei-dyshel/vscode";

/**
 * Generate the Mac keybindings that send control sequences to the terminal.
 */
export function generateMacTermBindings() {
  // each key names the control sequence it sends
  const mapping = {
    "cmd+a": "\u{1}",
    "cmd+e": "\u{5}",
    "cmd+c": "\u{3}",
    "cmd+w": "\u{17}",
    "cmd+r": "\u{12}",
    "cmd+n": "\u{E}",
    "cmd+p": "\u{10}",
    "cmd+u": "\u{15}",
    "cmd+shift+k": "\u{B}",
    "alt+b": "\u{1B}b",
    "alt+f": "\u{1B}f",
  };

  const keybindings: ExtensionPackageJson.KeyBinding[] = [];

  for (const [key, code] of Object.entries(mapping)) {
    keybindings.push({
      key,
      command: "workbench.action.terminal.sendSequence",
      when: "terminalFocus && isMac",
      args: { text: code },
    });
  }

  const json: ExtensionPackageJson.Manifest = {
    contributes: { keybindings },
  };

  return json;
}
