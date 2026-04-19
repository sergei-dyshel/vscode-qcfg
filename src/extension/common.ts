import type { Commands } from "@sergei-dyshel/vscode";

export const baseCommandsMetadata = {
  namePrefix: "qcfg",
  category: "qcfg",
} satisfies Commands.BaseMetadata;

/**
 * Metadata to use for commands defined by `qcfg-js-vscdoe` library, to
 * differentiate from `qcfg-ui`.
 */
export const baseSharedCommandsMetadata = {
  namePrefix: "qcfg-ws",
  category: "qcfg-ws",
} satisfies Commands.BaseMetadata;
