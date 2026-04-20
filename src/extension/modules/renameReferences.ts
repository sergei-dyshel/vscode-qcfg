import { filterNonNull } from "@sergei-dyshel/typescript/array";
import { assert, assertNotNull, check } from "@sergei-dyshel/typescript/error";
import {
  Commands,
  getActiveTextEditor,
  rangeAsSelection,
  URI,
} from "@sergei-dyshel/vscode";
import { When } from "@sergei-dyshel/vscode/when";
import type { ExtensionContext } from "vscode";
import { window, workspace, WorkspaceEdit } from "vscode";
import { baseCommandsMetadata } from "../common";
import { logger } from "../logging";
import { Modules } from "./module";
import { dedupeLocations, resolveLocations } from "./savedSearch";
import { executeReferenceProvider } from "./search";
import { revealSelection } from "./textUtils";

async function renameReferences(needsConfirmation: boolean) {
  const editor = getActiveTextEditor();
  const position = editor.selection.active;
  const document = editor.document;
  const wordRange = document.getWordRangeAtPosition(position);
  assertNotNull(wordRange, "Cursor is not on word");

  const name = document.getText(wordRange);
  const locations = await executeReferenceProvider(document.uri, position);
  assert(locations.length > 0, `No references found for "${name}""`);

  const newName = await window.showInputBox({
    title: "Rename references",
    value: name,
    placeHolder: `Enter new name for "${name}"`,
  });
  if (!newName) return;

  await resolveLocations(locations);
  const dedupedLocations = dedupeLocations(locations);
  const edit = new WorkspaceEdit();
  for (const location of dedupedLocations) {
    let word: string;
    try {
      const doc = await workspace.openTextDocument(location.uri);
      word = doc.getText(location.range);
    } catch (err) {
      logger.error(`Failed to open document ${location.uri}: ${err}`);
      continue;
    }
    let invalid = false;
    if (word !== name) invalid = true;
    const label = invalid
      ? "Invalid range"
      : (workspace.getWorkspaceFolder(location.uri)?.name ??
        "Not in workspace");
    const metadata =
      needsConfirmation || invalid ? { label, needsConfirmation } : undefined;
    edit.replace(location.uri, location.range, newName, metadata);
  }
  assert(await workspace.applyEdit(edit), "Rename failed");
}

async function selectReferences() {
  const editor = getActiveTextEditor();
  const uri = editor.document.uri;
  const locations = await executeReferenceProvider(
    uri,
    editor.selection.active,
  );
  const ranges = filterNonNull(
    locations.map((loc) => (URI.equals(loc.uri, uri) ? loc.range : undefined)),
  );
  assert(ranges.length > 0, "No references found");
  check(ranges.length > 1, "Only one occurence");
  editor.selections = ranges.map((range) => rangeAsSelection(range));
  revealSelection(editor);
}

// eslint-disable-next-line unicorn/no-null
@Commands.Global({ ...baseCommandsMetadata, nameInfix: null })
// eslint-disable-next-line @typescript-eslint/no-extraneous-class
export class RenameReferencesCommands {
  @Commands.GlobalCommand({
    title: "Rename all references of current symbol",
    keybinding: { key: "cmd+f2", when: When.editorTextFocus },
  })
  static async renameReferences() {
    return renameReferences(false /* needsConfirmation */);
  }

  @Commands.GlobalCommand({
    title: "Rename all references of current symbol (with confirmation)",
    nameSuffix: "renameReferences.withConfirmation",
    keybinding: { key: "cmd+shift+f2", when: When.editorTextFocus },
  })
  static async renameReferencesWithConfirmation() {
    return renameReferences(true /* needsConfirmation */);
  }

  @Commands.GlobalCommand({
    title: "Select references in current document",
    keybinding: { key: "alt+f2", when: When.editorTextFocus },
  })
  static async selectReferences() {
    return selectReferences();
  }
}

// eslint-disable-next-line @typescript-eslint/no-empty-function
function activate(_context: ExtensionContext) {}

Modules.register(activate);
