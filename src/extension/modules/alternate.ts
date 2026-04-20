import { exists } from "@sergei-dyshel/node/filesystem";
import { basename, stripExt } from "@sergei-dyshel/node/path";
import { assertNotNull } from "@sergei-dyshel/typescript/error";
import {
  Commands,
  GenericQuickPick,
  getActiveTextEditor,
} from "@sergei-dyshel/vscode";
import { extname, relative } from "node:path";
import type { ExtensionContext } from "vscode";
import { RelativePattern, Uri, window, workspace } from "vscode";
import { baseCommandsMetadata } from "../common";
import { getConfiguration } from "../utils/configuration";
import { getDocumentWorkspaceFolder } from "../utils/document";
import { Modules } from "./module";

@Commands.Global({ ...baseCommandsMetadata, nameInfix: "alternate" })
// eslint-disable-next-line @typescript-eslint/no-extraneous-class
export class AlternateCommands {
  @Commands.GlobalCommand({
    title: "Switch to alternate file",
    nameSuffix: "switch",
    keybinding: "alt+a",
  })
  static async switchAlternate() {
    const editor = getActiveTextEditor();
    const document = editor.document;
    const filePath = document.fileName;
    const relPath = workspace.asRelativePath(document.fileName);
    const ext = extname(filePath);
    const mapping = getConfiguration().getNotNull("qcfg.alternate.mapping");
    const altExts = mapping[ext];
    assertNotNull(altExts, `No alternate mapping configured for ${ext}`);
    const altFiles = altExts.map((altExt) => stripExt(filePath) + altExt);
    for (const alt of altFiles) {
      const doesExist = await exists(alt);
      if (!doesExist) continue;
      await window.showTextDocument(Uri.file(alt), {
        viewColumn: editor.viewColumn,
      });
      return;
    }
    for (const altExt of altExts) {
      const shortName = basename(filePath, true) + altExt;
      const folder = getDocumentWorkspaceFolder(filePath);
      assertNotNull(folder);
      const pattern = new RelativePattern(folder, "**/" + shortName);
      const files = await workspace.findFiles(pattern);
      if (files.length === 0) {
        continue;
      }
      if (files.length === 1) {
        await window.showTextDocument(files[0], {
          viewColumn: editor.viewColumn,
        });
        return;
      }
      const qp = new GenericQuickPick(
        (uri) => ({
          label: relative(folder.uri.fsPath, uri.fsPath),
        }),
        files,
      );
      const file = await qp.select();
      if (file) {
        await window.showTextDocument(file, {
          viewColumn: editor.viewColumn,
        });
      }
      return;
    }
    await window.showWarningMessage(
      `Alternate file for "${relPath}" does not exist`,
    );
  }
}

// eslint-disable-next-line @typescript-eslint/no-empty-function
function activate(_context: ExtensionContext) {}

Modules.register(activate);
