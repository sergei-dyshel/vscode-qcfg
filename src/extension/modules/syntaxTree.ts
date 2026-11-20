import { TimeoutTimer } from "@sergei-dyshel/node";
import { InstanceLogger, ModuleLogger } from "@sergei-dyshel/node/logging";
import { assert, assertNotNull } from "@sergei-dyshel/typescript/error";
import { DefaultMap } from "@sergei-dyshel/typescript/map";
import { Commands, getActiveTextEditor } from "@sergei-dyshel/vscode";
import {
  listen,
  reportErrorsAndRethrow,
  reportErrorsNoRethrow,
} from "@sergei-dyshel/vscode/error-handling";
import { parse } from "node:path";
import type * as vscode from "vscode";
import type {
  Event,
  ExtensionContext,
  TextDocument,
  TextDocumentChangeEvent,
  TextEditor,
} from "vscode";
import { EventEmitter, Position, Range, window, workspace } from "vscode";
import type {
  SyntaxNode,
  SyntaxTree,
  SyntaxTreeEdit,
} from "../../library/treeSitter";
import { nodeCompare, TreeSitter } from "../../library/treeSitter";
import { baseCommandsMetadata } from "../common";
import { mapAsync } from "./async";
import { NumRange } from "./documentUtils";
import { Modules } from "@sergei-dyshel/vscode";

const UPDATE_DELAY_MS = 1000;

const logger = new ModuleLogger({ name: "syntaxTree" });

export function nodeOffsetRange(node: SyntaxNode): NumRange {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-explicit-any
  const node_ = node as any;
  node_.offsetRange_ ??= new NumRange(node.startIndex, node.endIndex);
  return node_.offsetRange_;
}

export function nodeRange(node: SyntaxNode): Range {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-explicit-any
  const node_ = node as any;

  node_.range_ ??= new Range(nodeStart(node), nodeEnd(node));
  return node_.range_;
}

export function nodeStart(node: SyntaxNode): Position {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-explicit-any
  const node_ = node as any;
  node_.start_ ??= new Position(
    node.startPosition.row,
    node.startPosition.column,
  );
  return node_.start_;
}

export function nodeEnd(node: SyntaxNode): Position {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-explicit-any
  const node_ = node as any;
  node_.end_ ??= new Position(node.endPosition.row, node.endPosition.column);
  return node_.end_;
}

export namespace SyntaxTrees {
  export function get(document: TextDocument): SyntaxTree {
    checkDocumentSupported(document);
    return trees.get(document).get();
  }
  export function isDocumentSupported(document: TextDocument) {
    return TreeSitter.languageSupported(document.languageId);
  }
}

export interface SyntaxTreeUpdatedEvent {
  document: TextDocument;
  tree: SyntaxTree;
}

const emmiter = new EventEmitter<SyntaxTreeUpdatedEvent>();
export const onSyntaxTreeUpdated: Event<SyntaxTreeUpdatedEvent> = emmiter.event;

//
// Private
//

class DocumentContext {
  constructor(private readonly document: TextDocument) {
    this.logger = new InstanceLogger(parse(document.fileName).name, {
      parent: logger,
    });
    this.language = TreeSitter.language(document.languageId);
  }

  private tree?: SyntaxTree;
  private readonly timer = new TimeoutTimer();
  private readonly logger: InstanceLogger;
  private readonly language: TreeSitter.Language;

  get isUpToDate() {
    return this.tree?.version === this.document.version;
  }

  updateTree() {
    if (this.tree?.version === this.document.version) return;
    if (this.language.isLoading) {
      this.logger.debug("Language is still loading");
      this.scheduleUpdate();
      return;
    }
    const incremental = this.tree !== undefined;
    const version = this.document.version;
    const start = Date.now();
    this.tree = this.language.parse(this.document.getText(), {
      prevTree: this.tree,
    }) as SyntaxTree;
    const end = Date.now();
    this.logger.debug(
      `${incremental ? "Incremental" : "Full"} parsing took ${
        (end - start) / 1000
      } seconds (version ${version})`,
    );

    this.tree.version = version;
    emmiter.fire({ document: this.document, tree: this.tree });
  }

  applyChanges(changes: readonly vscode.TextDocumentContentChangeEvent[]) {
    assertNotNull(this.tree);
    // Each change is relative to the text left by the previous one, while
    // `this.document` already has all of them applied. So the new end must come
    // from the change itself: `positionAt` would be shifted by the later changes.
    for (const change of changes) {
      const delta: SyntaxTreeEdit = {
        startIndex: change.rangeOffset,
        oldEndIndex: change.rangeOffset + change.rangeLength,
        newEndIndex: change.rangeOffset + change.text.length,
        startPosition: asPoint(change.range.start),
        oldEndPosition: asPoint(change.range.end),
        newEndPosition: endPoint(change.range.start, change.text),
      };
      this.tree.edit(delta);
    }
  }

  onDocumentUpdated(
    changes: readonly vscode.TextDocumentContentChangeEvent[],
    scheduleUpdate = false,
  ) {
    if (!this.tree) return;
    if (changes.length === 0) return;
    this.applyChanges(changes);
    this.logger.trace(
      `Edited tree with ${changes.length} changes, tree version ${this.tree.version}, document version ${this.document.version}`,
    );
    if (scheduleUpdate) this.scheduleUpdate();
  }

  scheduleUpdate() {
    this.timer.start(() => {
      reportErrorsNoRethrow(() => {
        this.updateTree();
      })();
    }, UPDATE_DELAY_MS);
  }

  get(): SyntaxTree {
    if (!this.isUpToDate) this.updateTree();
    return this.tree!;
  }

  verify() {
    assertNotNull(this.tree);
    const fullTree = this.language.parse(this.document.getText());
    assert(
      nodeCompare(this.tree.rootNode, fullTree.rootNode),
      "Parsed trees are not equal",
    );
  }
}

const trees = new DefaultMap<TextDocument, DocumentContext>(
  (document) => new DocumentContext(document),
);

function asPoint(pos: Position): TreeSitter.Point {
  return { row: pos.line, column: pos.character };
}

/**
 * Point at the end of `text` inserted at `start`. Counts only `\n` as a row
 * break, like tree-sitter; inserted text uses the document's EOL, so with CRLF
 * the `\r` is the last column of the line, as in VS Code positions.
 */
function endPoint(start: Position, text: string): TreeSitter.Point {
  let row = start.line;
  let lineStart = -1;
  for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) {
    row++;
    lineStart = i + 1;
  }
  return lineStart === -1
    ? { row, column: start.character + text.length }
    : { row, column: text.length - lineStart };
}

function checkDocumentSupported(document: TextDocument) {
  if (!SyntaxTrees.isDocumentSupported(document))
    throw new Error(
      `Syntax tree not available for language "${document.languageId}"`,
    );
}

function onDidChangeTextDocument(event: TextDocumentChangeEvent) {
  const document = event.document;
  const scheduleUpdate = window.activeTextEditor?.document === document;
  if (SyntaxTrees.isDocumentSupported(document))
    trees.get(document).onDocumentUpdated(event.contentChanges, scheduleUpdate);
}

function onDidChangeActiveTextEditor(editor: TextEditor | undefined) {
  if (!editor) return;
  const document = editor.document;
  if (SyntaxTrees.isDocumentSupported(document))
    trees.get(document).scheduleUpdate();
}

function onDidChangeVisibleTextEditors(editors: readonly TextEditor[]) {
  void mapAsync(
    editors,
    reportErrorsAndRethrow(async (editor: TextEditor) => {
      const languageId = editor.document.languageId;
      if (!TreeSitter.languageSupported(languageId)) return;
      const language = TreeSitter.language(languageId);
      if (language.didLoad || language.isLoading) return;
      try {
        await language.load();
      } catch (err) {
        throw new Error(`Loading tree-sitter language "${languageId} failed`, {
          cause: err,
        });
      }
    }),
  );
}

function activate(context: ExtensionContext) {
  context.subscriptions.push(
    listen(workspace.onDidCloseTextDocument, (document) => {
      trees.delete(document);
    }),
    listen(workspace.onDidChangeTextDocument, onDidChangeTextDocument),
    listen(window.onDidChangeActiveTextEditor, onDidChangeActiveTextEditor),
    listen(window.onDidChangeVisibleTextEditors, onDidChangeVisibleTextEditors),
    listen(workspace.onDidCloseTextDocument, (doc) => {
      trees.delete(doc);
    }),
  );

  onDidChangeVisibleTextEditors(window.visibleTextEditors);
  onDidChangeActiveTextEditor(window.activeTextEditor);
}

@Commands.Global({ ...baseCommandsMetadata, nameInfix: "syntaxTree" })
export class SyntaxTreeCommands {
  @Commands.GlobalCommand({ title: "Verify syntax tree" })
  static verify() {
    trees.get(getActiveTextEditor().document).verify();
  }
}

Modules.register(activate);
