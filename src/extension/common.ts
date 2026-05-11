import type { Commands } from "@sergei-dyshel/vscode";

export { baseCommandsMetadata } from "./../interop";

/**
 * Metadata to use for commands defined by `qcfg-js-vscdoe` library, to
 * differentiate from `qcfg-ui`.
 */
export const baseSharedCommandsMetadata = {
  namePrefix: "qcfg-ws",
  category: "qcfg-ws",
} satisfies Commands.BaseMetadata;
