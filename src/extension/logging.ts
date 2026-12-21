import { RootLogger } from "@sergei-dyshel/node/logging";
import { registerStringifier, str } from "@sergei-dyshel/typescript";
import {
  configureLogging as configureVscodeLogging,
  defineCommonLoggingCommands,
} from "@sergei-dyshel/vscode";
import type { Point } from "@sergei-dyshel/vscode/tree-sitter";
import { Node } from "@sergei-dyshel/vscode/tree-sitter";
import type {
  TextDocument,
  TextDocumentContentChangeEvent,
  TextEditor,
} from "vscode";
import { Location, Position, Range, Selection, Uri, workspace } from "vscode";
import { configuration } from "../library/configuration";
import { baseSharedCommandsMetadata } from "./common";

export const logger = RootLogger.get();

export async function setupLogging() {
  await configureVscodeLogging("qcfg-ws");
}

defineCommonLoggingCommands(
  { ...baseSharedCommandsMetadata },
  {
    openPathExternalConfig: configuration.general.openPathExternal,
  },
);

// VSCode-specific stringifiers

function stringifyTextEditor(editor: TextEditor) {
  const doc = editor.document;
  const relpath = workspace.asRelativePath(doc.fileName);
  if (editor.viewColumn) {
    return `<${relpath}(${editor.viewColumn})}>`;
  }
  return `<${relpath}>`;
}

/**
 * Stringify a text document or editor by its fields, or return `undefined`.
 */
function stringifyTextDocumentOrEditor(x: object): string | undefined {
  if ("fileName" in x && "uri" in x) {
    // TextDocument
    const doc = x as TextDocument;
    const relpath = stringifyVscode(doc.uri);
    return `<${relpath}>`;
  }
  if ("document" in x && "viewColumn" in x) {
    // TextEditor
    return stringifyTextEditor(x as TextEditor);
  }
  return undefined;
}

/**
 * Stringify a content change or a point by its fields, or return `undefined`.
 */
function stringifyChangeEventOrPoint(x: object): string | undefined {
  if ("range" in x && "rangeOffset" in x && "rangeLength" in x && "text" in x) {
    const event = x as TextDocumentContentChangeEvent;
    return str`${event.range},${event.rangeOffset},${event.rangeLength}:${JSON.stringify(event.text)}`;
  }
  if ("row" in x && "column" in x) {
    // treeSitter.Point
    const point = x as Point;
    return `(${point.row},${point.column})`;
  }
  return undefined;
}

/**
 * Stringify a VSCode-specific object, or return `undefined` if it is not one.
 */
function stringifyVscode(x: object): string | undefined {
  if (x instanceof Uri) {
    if (x.scheme === "file") return workspace.asRelativePath(x);
    return x.toString(true /* skip encoding */);
  }
  const documentOrEditor = stringifyTextDocumentOrEditor(x);
  if (documentOrEditor !== undefined) return documentOrEditor;
  if (x instanceof Location) {
    return str`<${x.uri}${x.range}>`;
  }
  if (x instanceof Position) {
    return `(${x.line},${x.character})`;
  }
  if (x instanceof Selection) {
    const sel = x;
    // eslint-disable-next-line unicorn/no-useless-recursion -- recurses once, into a position
    if (sel.anchor.isEqual(sel.active)) return stringifyVscode(sel.anchor);
    if (sel.anchor.isBefore(sel.active))
      return str`${sel.anchor}->${sel.active}`;
    return str`${sel.active}<-${sel.anchor}`;
  }
  if (x instanceof Range) {
    // eslint-disable-next-line unicorn/no-useless-recursion -- recurses once, into a position
    if (x.start.isEqual(x.end)) return stringifyVscode(x.start);
    return str`[${x.start}..${x.end}]`;
  }
  const changeEventOrPoint = stringifyChangeEventOrPoint(x);
  if (changeEventOrPoint !== undefined) return changeEventOrPoint;
  // IMPROVE: this will load tree-sitter NAPI module, try to avoid this
  if (x instanceof Node) {
    const start = x.startPosition();
    const end = x.endPosition();
    return `<${x.kind()} [${start.row}:${start.column}..${end.row}:${end.column}]>`;
  }
  return undefined;
}

registerStringifier(stringifyVscode);
