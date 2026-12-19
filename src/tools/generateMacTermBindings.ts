import type { ExtensionPackageJson } from "@sergei-dyshel/vscode";

export function generateMacTermBindings() {
  // each key names the control sequence it sends
  const mapping = {
    // eslint-disable-next-line unicorn/no-magic-escape-sequences
    "cmd+a": "\u{1}",
    // eslint-disable-next-line unicorn/no-magic-escape-sequences
    "cmd+e": "\u{5}",
    // eslint-disable-next-line unicorn/no-magic-escape-sequences
    "cmd+c": "\u{3}",
    // eslint-disable-next-line unicorn/no-magic-escape-sequences
    "cmd+w": "\u{17}",
    // eslint-disable-next-line unicorn/no-magic-escape-sequences
    "cmd+r": "\u{12}",
    // eslint-disable-next-line unicorn/no-magic-escape-sequences
    "cmd+n": "\u{E}",
    // eslint-disable-next-line unicorn/no-magic-escape-sequences
    "cmd+p": "\u{10}",
    // eslint-disable-next-line unicorn/no-magic-escape-sequences
    "cmd+u": "\u{15}",
    // eslint-disable-next-line unicorn/no-magic-escape-sequences
    "cmd+shift+k": "\u{B}",
    // eslint-disable-next-line unicorn/no-magic-escape-sequences
    "alt+b": "\u{1B}b",
    // eslint-disable-next-line unicorn/no-magic-escape-sequences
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
