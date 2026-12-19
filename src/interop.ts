import type { Commands } from "@sergei-dyshel/vscode";
import { commands } from "vscode";

export const baseCommandsMetadata = {
  namePrefix: "qcfg",
  category: "qcfg",
} satisfies Commands.BaseMetadata;

/**
 * Vscode extension interoperability command.
 *
 * Glues definition of command in one extension with execution in another.
 *
 * NOTE: `R` must be the return type of the command implemetation (not the
 * promise of it).
 */
export class InteropCommand<
  T extends unknown[] = unknown[],
  R = Promise<void>,
> {
  constructor(readonly id: string) {}

  /** Register the command. To be called by extension that defines it. */
  register(fn: (...args: T) => R) {
    return commands.registerCommand(this.id, fn);
  }

  /**
   * Execute the command.
   *
   * To be called by extension that uses it. Return type will always be a
   * promise even if command implemetation is sync.
   */
  run(...args: T) {
    return commands.executeCommand(this.id, ...args) as Promise<Awaited<R>>;
  }

  /**
   * Check if command exists, i.e. if it was already registered
   */
  async exists() {
    return (await commands.getCommands()).includes(this.id);
  }
}

/**
 * Focus current window.
 *
 * Defined in vscode-qcfg-ui.
 */
export const focusWindow = new InteropCommand("qcfg.window.focus");

// eslint-disable-next-line unicorn/no-non-function-verb-prefix -- an interop command, named after the action it runs
export const setWindowId = new InteropCommand<[windowId: number], void>(
  "qcfg.window.setId",
);

export interface OsNotificationOptions {
  timeoutSec?: number;
  /** Only show when not focused */
  unfocusedOnly?: boolean;
}

/**
 * Show notification using OS builtin system.
 *
 * Defined in vscode-qcfg-ui.
 */
export const showOsNotification = new InteropCommand<
  [message: string, options?: OsNotificationOptions],
  void
>("qcfg.showOsNotification");
