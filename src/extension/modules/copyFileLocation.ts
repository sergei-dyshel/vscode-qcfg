/**
 * @file Commands that copy the file location with the selected lines.
 *
 *   A selection within a single line is taken for an identifier and copied in
 *   front of the location.
 */

import { isSubPath, relPath, tildify } from "@sergei-dyshel/node/path";
import { check } from "@sergei-dyshel/typescript/error";
import {
  Commands,
  getActiveTextEditor,
  getLineRangeContext,
  Message,
  type LineContext,
} from "@sergei-dyshel/vscode";
import type { Uri } from "vscode";
import { env, workspace } from "vscode";
import { configuration } from "../../library/configuration";
import { baseCommandsMetadata } from "../common";

const config = configuration.copyFileLocation;

const lineNumberMenuItem: Commands.MenuItem = { group: "copyFileLocation" };

@Commands.Global({ ...baseCommandsMetadata, nameInfix: "copyFileLocation" })
export class CopyFileLocationCommands {
  @Commands.GlobalCommand({
    title: "Copy relative file location",
    menus: { [Commands.Menu.LINE_NUMBER_CONTEXT]: lineNumberMenuItem },
  })
  static async relative(context?: LineContext) {
    await copyFileLocation(context, relativePath);
    Message.short("Copied relative file location");
  }

  @Commands.GlobalCommand({
    title: "Copy absolute file location",
    menus: { [Commands.Menu.LINE_NUMBER_CONTEXT]: lineNumberMenuItem },
  })
  static async absolute(context?: LineContext) {
    await copyFileLocation(context, absolutePath);
    Message.short("Copied absolute file location");
  }
}

// PRIVATE

/**
 * Copy the path of the file followed by the lines that the command runs on.
 */
async function copyFileLocation(
  context: LineContext | undefined,
  formatPath: (uri: Uri) => string,
) {
  const { uri, startLine, endLine } = getLineRangeContext(context);
  const lines =
    startLine === endLine ? String(startLine) : `${startLine}-${endLine}`;
  const location = `${config.prefix.get()}${formatPath(uri)}:${lines}`;
  // a click in the line number context menu asks for lines, not selected text
  const identifier = context ? undefined : selectedIdentifier();
  await env.clipboard.writeText(
    identifier === undefined ? location : `\`${identifier}\` (at ${location})`,
  );
}

/**
 * Get the text selected within a single line of the active editor, if the
 * settings ask to copy it and it does not cover the whole line.
 */
function selectedIdentifier() {
  if (!config.copySelectedIdentifier.get()) return undefined;
  const { document, selection } = getActiveTextEditor();
  if (!selection.isSingleLine) return undefined;
  const text = document.getText(selection).trim();
  const lineText = document.lineAt(selection.start.line).text.trim();
  return text === "" || text === lineText ? undefined : text;
}

/**
 * Format the path of the file relative to the folder that the settings select
 * for relative paths.
 */
function relativePath(uri: Uri) {
  const dotSlash = config.prependDotSlash.get() ? "./" : "";
  switch (config.relativePathBase.get()) {
    case "workspaceFolder": {
      const folder = workspace.getWorkspaceFolder(uri);
      if (!folder) return absolutePath(uri);
      const path = workspace.asRelativePath(
        uri,
        false /* includeWorkspaceFolder */,
      );
      const prependFolderName =
        (workspace.workspaceFolders?.length ?? 0) > 1 &&
        (folder.index > 0 || config.prependFirstFolderName.get());
      return prependFolderName ? `${folder.name}/${path}` : dotSlash + path;
    }
    case "firstWorkspaceFolder": {
      const folder = workspace.workspaceFolders?.[0];
      if (folder?.uri.scheme !== uri.scheme) return absolutePath(uri);
      if (isSubPath(folder.uri.fsPath, uri.fsPath))
        return dotSlash + relPath(folder.uri.fsPath, uri.fsPath);
      return config.alwaysRelative.get()
        ? relPath(folder.uri.fsPath, uri.fsPath)
        : absolutePath(uri);
    }
  }
}

/**
 * Format the absolute path of the file, with `~` if the settings ask for it.
 */
function absolutePath(uri: Uri) {
  check(
    uri.scheme === "file",
    `File with scheme ${uri.scheme} is not on disk and has no absolute path`,
  );
  return config.tildify.get() ? tildify(uri.fsPath) : uri.fsPath;
}
