import { TimeoutTimer } from "@sergei-dyshel/node";
import { InstanceLogger, ModuleLogger } from "@sergei-dyshel/node/logging";
import { OffsetIndex } from "@sergei-dyshel/node/unicode";
import { memoizeWeak } from "@sergei-dyshel/typescript";
import { assert } from "@sergei-dyshel/typescript/error";
import { DefaultMap } from "@sergei-dyshel/typescript/map";
import {
  Commands,
  getActiveTextEditor,
  Message,
  Modules,
} from "@sergei-dyshel/vscode";
import {
  handleError,
  listen,
  reportErrorsNoRethrow,
} from "@sergei-dyshel/vscode/error-handling";
import type { Node, Point, Tree } from "@sergei-dyshel/vscode/tree-sitter";
import {
  inputEdit,
  Language,
  sameSubtree,
} from "@sergei-dyshel/vscode/tree-sitter";
import { parse } from "node:path";
import type {
  Event,
  ExtensionContext,
  TextDocument,
  TextDocumentChangeEvent,
  TextDocumentContentChangeEvent,
  TextEditor,
} from "vscode";
import { EventEmitter, Position, Range, window, workspace } from "vscode";
import { configuration } from "../../library/configuration";
import { baseCommandsMetadata } from "../common";

/** Logger of the module, the parent of the loggers of the documents. */
const logger = new ModuleLogger({ name: "syntaxTree" });

/** Range of the node, computed with the index of the document's last tree. */
export const nodeRange = memoizeWeak(
  (node: Node, document: TextDocument): Range =>
    new Range(nodeStart(node, document), nodeEnd(node, document)),
);

/** Start of the node, computed with the index of the document's last tree. */
export const nodeStart = memoizeWeak(
  (node: Node, document: TextDocument): Position =>
    toPosition(
      node.startPosition(),
      node.startByte(),
      trees.get(document).index,
    ),
);

/** End of the node, computed with the index of the document's last tree. */
export const nodeEnd = memoizeWeak(
  (node: Node, document: TextDocument): Position =>
    toPosition(node.endPosition(), node.endByte(), trees.get(document).index),
);

/** Syntax trees of the documents whose languages have them. */
export namespace SyntaxTrees {
  /**
   * Get the tree of the document, parsing it first when it is older.
   */
  export function get(document: TextDocument): Tree {
    return trees.get(document).get();
  }

  /** Whether the document's language has syntax trees. */
  export function isDocumentSupported(document: TextDocument) {
    return languageOf(document) !== undefined;
  }

  /** VSCode language IDs of the documents that have syntax trees. */
  export function supportedLanguageIds(): string[] {
    return Object.keys(configuration.treeSitter.languages.get());
  }
}

/** Event of a new syntax tree of a document, parsed from its current text. */
export interface SyntaxTreeUpdatedEvent {
  /** Document of the tree. */
  document: TextDocument;

  /** New syntax tree of the document. */
  tree: Tree;
}

/** Emitter of {@link onSyntaxTreeUpdated}. */
const emmiter = new EventEmitter<SyntaxTreeUpdatedEvent>();

/** Event fired after each parse of the syntax tree of a document. */
export const onSyntaxTreeUpdated: Event<SyntaxTreeUpdatedEvent> = emmiter.event;

//
// Private
//

/** Value of the setting of the same name, kept current by its handler. */
let maxIncrementalChanges = 0;

/** Value of the setting of the same name, kept current by its handler. */
let updateDelayMillis = 0;

/**
 * Syntax tree of one document, updated from the changes since its last parse.
 *
 * NOTE: the language ID of the document is fixed for the life of its context,
 * since VSCode closes and reopens a document whose language ID changes. Its
 * tree-sitter language follows the setting of languages, and a tree parsed with
 * another language is parsed again from scratch.
 */
class DocumentContext {
  /**
   * Create the context of the document, which may have no syntax trees.
   */
  constructor(private readonly document: TextDocument) {
    this.logger = new InstanceLogger(parse(document.fileName).name, {
      parent: logger,
    });
  }

  /** Index of the text of the tree, of no text when there is no tree. */
  index = new OffsetIndex("");

  /** Last parsed tree, `undefined` before the first parse. */
  private tree?: Tree;

  /** Tree-sitter language that the tree was parsed with. */
  private treeLanguage?: Language;

  /** Version of the document that the tree was parsed from. */
  private version?: number;

  /** Changes since the tree was parsed, `undefined` to parse from scratch. */
  private changes?: TextDocumentContentChangeEvent[];

  /** Version of the document after its last change event with changes. */
  private queuedVersion?: number;

  /** Timer of the update after the last change in the active editor. */
  private readonly timer = new TimeoutTimer();

  /** Logger named after the document's file. */
  private readonly logger: InstanceLogger;

  /**
   * Parse the document when the tree is older or of another language, from the
   * tree when possible.
   */
  updateTree() {
    // checked even when the tree is up to date, since the setting may have
    // changed or removed the language since the tree was parsed
    const language = this.checkLanguage();
    const version = this.document.version;
    if (this.version === version && this.treeLanguage === language) return;
    // a tree of another language cannot be reparsed with this one
    if (this.treeLanguage !== language) this.changes = undefined;
    language.load();
    const text = this.document.getText();
    const timeoutMillis = configuration.treeSitter.parseTimeoutMillis.get();
    const changeCount = this.changes?.length;
    const start = performance.now();
    let tree = this.parseIncrementally(text, timeoutMillis);
    const incremental = tree !== undefined;
    let index = this.index;
    if (!tree) {
      // a failure of this parse leaves the next update to parse from scratch
      this.changes = undefined;
      index = new OffsetIndex(text);
      // every caller passes the error of a failed parse to `handleError`
      tree = language.parse(text, { timeoutMillis });
    }
    const elapsed = performance.now() - start;
    this.logger.debug(
      (incremental
        ? `Incremental parsing of ${changeCount} changes`
        : "Full parsing") +
        ` took ${elapsed.toFixed(1)} ms (version ${version})`,
    );

    this.tree = tree;
    this.treeLanguage = language;
    this.version = version;
    this.index = index;
    this.changes = [];
    this.queuedVersion = version;
    emmiter.fire({ document: this.document, tree });
  }

  /**
   * Queue the changes of the event for the next update, scheduling it if asked.
   */
  onDocumentUpdated(event: TextDocumentChangeEvent, scheduleUpdate = false) {
    const changes = event.contentChanges;
    const version = event.document.version;
    /**
     * There is no tree before the first parse, or after an update whose
     * incremental and full parses both failed, and the next update parses from
     * scratch in either case. The change schedules no update either: a document
     * whose parse keeps timing out, such as a very large one, would otherwise
     * be parsed again after every change. It is parsed again when its tree is
     * requested or its editor becomes active.
     */
    if (!this.tree || this.version === undefined) return;
    if (changes.length === 0) {
      // an event without changes, e.g. for a new dirty state, keeps the version
      if (version !== this.queuedVersion) {
        const message =
          `Version of "${this.document.fileName}" changed ` +
          `from ${this.queuedVersion} to ${version} without changes`;
        this.logger.error(message);
        Message.show("error", message);
        this.queuedVersion = version;
        this.changes = undefined;
      }
      return;
    }
    // a parse requested by an earlier listener already has these changes
    if (version <= this.version) return;
    this.queuedVersion = version;
    if (this.changes) {
      if (this.changes.length + changes.length > maxIncrementalChanges) {
        this.logger.debug(
          `More than ${maxIncrementalChanges} changes since the last parse, ` +
            "the next one starts from scratch",
        );
        this.changes = undefined;
      } else {
        this.changes.push(...changes);
        this.logger.trace(
          `Queued ${changes.length} changes, ` +
            `tree version ${this.version}, document version ${version}`,
        );
      }
    }
    if (scheduleUpdate) this.scheduleUpdate();
  }

  /**
   * Update the tree after the delay, starting the delay over if it is running.
   */
  scheduleUpdate() {
    this.timer.start(() => {
      // a document no longer active is parsed when its tree is requested
      if (window.activeTextEditor?.document !== this.document) return;
      // the lookup throws on an invalid setting, which the handler reports
      reportErrorsNoRethrow(() => {
        const { language } = this;
        // the failure was reported when the language failed to load
        if (!language || language.loadError) return;
        this.updateTree();
      })();
    }, updateDelayMillis);
  }

  /**
   * Get the tree, parsing the document first when the tree is older.
   */
  get(): Tree {
    this.updateTree();
    return this.tree!;
  }

  /**
   * Check that the updated tree equals a full parse of the document.
   */
  verify() {
    const tree = this.get();
    const fullTree = this.checkLanguage().parse(this.document.getText(), {
      timeoutMillis: configuration.treeSitter.parseTimeoutMillis.get(),
    });
    assert(
      sameSubtree(tree.rootNode(), fullTree.rootNode()),
      "Parsed trees are not equal",
    );
  }

  /** Stop the scheduled update, as the document closed. */
  dispose() {
    this.timer.dispose();
  }

  /** Tree-sitter language of the document in the current settings. */
  private get language(): Language | undefined {
    return languageOf(this.document);
  }

  /**
   * Get the tree-sitter language of the document, throwing when it has none.
   */
  private checkLanguage(): Language {
    const { language } = this;
    if (!language)
      throw new Error(
        `Syntax tree not available for language "${this.document.languageId}"`,
      );
    return language;
  }

  /**
   * Parse the text from the tree with its language, `undefined` when that is
   * not possible.
   *
   * NOTE: pass the current text of the document, which the queued changes lead
   * to.
   */
  private parseIncrementally(
    text: string,
    timeoutMillis: number,
  ): Tree | undefined {
    let tree = this.tree;
    const language = this.treeLanguage;
    if (
      !tree ||
      !language ||
      !this.changes ||
      // the setting may have been lowered since the changes were queued
      this.changes.length > maxIncrementalChanges ||
      // a change event that has not reached the listener yet
      this.queuedVersion !== this.document.version
    )
      return undefined;
    try {
      for (const change of this.changes) {
        // the edit converts offsets of the text before the change, which the
        // index describes until the change is applied to it
        tree = tree.edited(inputEdit(this.index, change));
        this.index.applyChange(change);
      }
      // a lost or doubled change fails this unless it kept the length
      assert(
        this.index.utf16Length === text.length,
        `Replayed changes give a text of ${this.index.utf16Length} units ` +
          `instead of ${text.length}`,
      );
      return language.parse(text, { timeoutMillis, oldTree: tree });
    } catch (err) {
      // the index has changes applied that the tree does not have
      this.tree = undefined;
      this.treeLanguage = undefined;
      this.version = undefined;
      this.index = new OffsetIndex("");
      handleError(err, { msgPrefix: "Incremental parsing failed: " });
      return undefined;
    }
  }
}

/** Context of each document whose tree was requested or scheduled. */
const trees = new DefaultMap<TextDocument, DocumentContext>(
  (document) => new DocumentContext(document),
);

/**
 * Get the tree-sitter language of the document from the current settings.
 */
function languageOf(document: TextDocument): Language | undefined {
  const languages = configuration.treeSitter.languages.get();
  const { languageId } = document;
  return Object.hasOwn(languages, languageId)
    ? Language.get(languages[languageId])
    : undefined;
}

/**
 * Convert a point of a node to a position, from the point's byte offset.
 */
function toPosition(
  point: Point,
  byteOffset: number,
  index: OffsetIndex,
): Position {
  // the line starts the point's byte column before the point
  const lineStart = index.toUtf16(byteOffset - point.column);
  return new Position(point.row, index.toUtf16(byteOffset) - lineStart);
}

/**
 * Queue the changes of the event, scheduling an update in the active editor.
 */
function onDidChangeTextDocument(event: TextDocumentChangeEvent) {
  const document = event.document;
  // only a document whose tree was requested or scheduled has changes to
  // queue, so the others are passed over without reading the settings
  if (!trees.has(document)) return;
  const scheduleUpdate = window.activeTextEditor?.document === document;
  trees.get(document).onDocumentUpdated(event, scheduleUpdate);
}

/**
 * Schedule an update of the tree of the newly active editor's document.
 */
function onDidChangeActiveTextEditor(editor: TextEditor | undefined) {
  if (editor) trees.get(editor.document).scheduleUpdate();
}

/**
 * Load the languages of the documents of the visible editors.
 */
function onDidChangeVisibleTextEditors(editors: readonly TextEditor[]) {
  for (const editor of editors) {
    const language = languageOf(editor.document);
    if (!language || language.loaded || language.loadError) continue;
    reportErrorsNoRethrow(() => {
      language.load();
    })();
  }
}

/**
 * Activate the module: follow the documents, the editors and the settings.
 */
function activate(context: ExtensionContext) {
  context.subscriptions.push(
    // VSCode also closes and reopens a document whose language ID changes
    listen(workspace.onDidCloseTextDocument, (document) => {
      if (trees.has(document)) trees.get(document).dispose();
      trees.delete(document);
    }),
    listen(workspace.onDidChangeTextDocument, onDidChangeTextDocument),
    listen(window.onDidChangeActiveTextEditor, onDidChangeActiveTextEditor),
    listen(window.onDidChangeVisibleTextEditors, onDidChangeVisibleTextEditors),
    // the editors may show documents whose languages the setting has added or
    // changed
    configuration.treeSitter.languages.onDidChange(() => {
      onDidChangeVisibleTextEditors(window.visibleTextEditors);
      onDidChangeActiveTextEditor(window.activeTextEditor);
    }),
    // change events of a document read these values, so they are cached
    // rather than read and validated from the configuration each time
    configuration.treeSitter.maxIncrementalChanges.onDidChange(
      (value) => {
        maxIncrementalChanges = value;
      },
      { initial: true },
    ),
    configuration.treeSitter.updateDelayMillis.onDidChange(
      (value) => {
        updateDelayMillis = value;
      },
      { initial: true },
    ),
  );

  /**
   * An invalid setting must not throw from here, since `Modules.activateAll`
   * does not catch and the modules after this one would not activate.
   */
  reportErrorsNoRethrow(onDidChangeVisibleTextEditors)(
    window.visibleTextEditors,
  );
  onDidChangeActiveTextEditor(window.activeTextEditor);
}

/** Commands on the syntax tree of the active editor's document. */
@Commands.Global({ ...baseCommandsMetadata, nameInfix: "syntaxTree" })
export class SyntaxTreeCommands {
  /** Check the tree of the active editor's document against a full parse. */
  @Commands.GlobalCommand({ title: "Verify syntax tree" })
  static verify() {
    trees.get(getActiveTextEditor().document).verify();
  }
}

Modules.register(activate);
