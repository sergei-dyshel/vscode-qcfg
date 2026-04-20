import { InstanceLogger, ModuleLogger } from "@sergei-dyshel/node/logging";
import { str, stringify } from "@sergei-dyshel/typescript";
import { removeFirst } from "@sergei-dyshel/typescript/array";
import {
  NonCriticalError,
  checkNotNull,
} from "@sergei-dyshel/typescript/error";
import { DefaultMap } from "@sergei-dyshel/typescript/map";
import {
  Commands,
  getActiveTextEditor,
  rangeAsSelection,
} from "@sergei-dyshel/vscode";
import { When } from "@sergei-dyshel/vscode/when";
import { parse } from "node:path";
import type {
  ExtensionContext,
  StatusBarItem,
  TextDocument,
  TextDocumentChangeEvent,
  TextDocumentContentChangeEvent,
  TextEditor,
  TextEditorSelectionChangeEvent,
} from "vscode";
import {
  Location,
  Range,
  Selection,
  StatusBarAlignment,
  window,
  workspace,
} from "vscode";
import { baseCommandsMetadata } from "../common";
import { NumRange } from "./documentUtils";
import { listenWrapped } from "./exception";
import { LiveRange } from "./liveLocation";
import { Modules } from "./module";
import { offsetPosition } from "./textUtils";
const HISTORY_SIZE = 20;

let status: StatusBarItem;
let lastDocHistory: DocumentHistory | undefined;

const logger = new ModuleLogger({ name: "DocumentHistory" });

function changeToOffsetRange(change: TextDocumentContentChangeEvent) {
  return NumRange.withLength(change.rangeOffset, change.text.length);
}

class DocumentHistory {
  private readonly ranges: LiveRange[] = [];
  private index = 0;
  private savedSelection?: Selection;
  private lastEdit?: Location;

  constructor(private readonly document: TextDocument) {
    const base = parse(document.fileName).base;
    this.logger = new InstanceLogger(base, { parent: logger });
  }

  get length() {
    return this.ranges.length;
  }

  get current() {
    return this.index;
  }

  get lastEditLocation() {
    return this.lastEdit;
  }

  processTextChange(change: TextDocumentContentChangeEvent) {
    this.lastEdit = new Location(this.document.uri, change.range.start);
    if (change.text.length === 0) return;
    this.logger.trace(stringify(change));
    const top = this.ranges.at(-1);
    if (top?.offsetRange.contains(changeToOffsetRange(change))) return;
    const range = new Range(
      change.range.start,
      offsetPosition(this.document, change.range.start, change.text.length),
    );
    const lrange = new LiveRange(this.document, range);
    lrange.register(() => {
      removeFirst(this.ranges, lrange);
      this.resetIndex();
    }, true /* mergeOnReplace */);
    this.ranges.push(lrange);
    if (this.ranges.length > HISTORY_SIZE) this.ranges.shift();
    this.resetIndex();
    this.logger.trace(str`Pushing ${lrange}`);
  }

  currentSelection(): Selection | undefined {
    if (this.index >= this.ranges.length) return undefined;
    return rangeAsSelection(this.ranges[this.index].range);
  }

  resetIndex() {
    this.index = this.ranges.length;
    this.savedSelection = undefined;
  }

  goBackward(selection: Selection): Selection {
    if (this.index === 0) throw new NonCriticalError("No backward  history");
    if (this.index === this.ranges.length) this.savedSelection = selection;
    this.index -= 1;
    this.logger.debug(
      `Going backward, (${this.index} more backward items, ${
        this.ranges.length - this.index
      } forward items)`,
    );
    return this.currentSelection()!;
  }

  goForward(): Selection {
    if (this.index === this.ranges.length)
      throw new NonCriticalError("No more forward history");
    this.index += 1;
    if (this.index === this.ranges.length) {
      const selection = this.savedSelection!;
      this.savedSelection = undefined;
      return selection;
    }
    this.logger.debug(
      `Going forward, (${this.index} more backward items, ${
        this.ranges.length - this.index
      } forward items`,
    );
    return this.currentSelection()!;
  }

  private readonly logger: InstanceLogger;
}

const history = new DefaultMap<TextDocument, DocumentHistory>(
  (document) => new DocumentHistory(document),
);

function onDidChangeTextDocument(event: TextDocumentChangeEvent) {
  const document = event.document;
  const changes = event.contentChanges;
  if (document.fileName.startsWith("extension-output")) return;
  if (changes.length === 0 || changes.length > 1) return;
  const docHistory = history.get(document);
  docHistory.processTextChange(changes[0]);
  endHistoryNavigation();
}

function onDidChangeTextEditorSelection(event: TextEditorSelectionChangeEvent) {
  const document = event.textEditor.document;
  if (document.fileName.startsWith("extension-output")) return;
  if (!history.has(document)) return;
  const docHistory = history.get(document);
  const historySelection = docHistory.currentSelection();
  if (
    historySelection &&
    event.selections.length === 1 &&
    event.selections[0].isEqual(historySelection)
  )
    return;
  endHistoryNavigation();
}

function endHistoryNavigation() {
  if (lastDocHistory) lastDocHistory.resetIndex();
  lastDocHistory = undefined;
  status.hide();
}

function startHistoryNavigation(docHistory: DocumentHistory) {
  lastDocHistory = docHistory;
  status.text = `edit ${docHistory.current} / ${docHistory.length}`;
  status.show();
}

function onDidChangeActiveTextEditor(_: TextEditor | undefined) {
  endHistoryNavigation();
}

function goBackward() {
  const editor = getActiveTextEditor();
  const document = editor.document;
  const docHistory = history.get(document);
  editor.selection = docHistory.goBackward(editor.selection);
  editor.revealRange(editor.selection);
  startHistoryNavigation(docHistory);
}

function goForward() {
  const editor = getActiveTextEditor();
  const document = editor.document;
  const docHistory = history.get(document);
  editor.selection = docHistory.goForward();
  editor.revealRange(editor.selection);
  startHistoryNavigation(docHistory);
}

function goLastEdit() {
  const editor = getActiveTextEditor();
  const document = editor.document;
  const docHistory = history.get(document);
  const lastEdit = docHistory.lastEditLocation;
  checkNotNull(lastEdit, "No edits were done yet");
  editor.selection = new Selection(lastEdit.range.start, lastEdit.range.start);
  editor.revealRange(lastEdit.range);
}

@Commands.Global({
  ...baseCommandsMetadata,
  nameInfix: "edit",
})
// eslint-disable-next-line @typescript-eslint/no-extraneous-class
export class EditHistoryCommands {
  @Commands.GlobalCommand({
    title: "Select previous text edit",
    keybinding: { key: "alt+o", when: When.editorFocus },
  })
  static previous() {
    goBackward();
  }

  @Commands.GlobalCommand({
    title: "Select next text edit",
    keybinding: { key: "alt+i", when: When.editorFocus },
  })
  static next() {
    goForward();
  }

  @Commands.GlobalCommand({
    title: "Go to last edit location",
    keybinding: { key: "cmd+m", when: When.editorFocus },
  })
  static lastLocation() {
    goLastEdit();
  }
}

function activate(context: ExtensionContext) {
  status = window.createStatusBarItem(StatusBarAlignment.Right);
  status.color = "yellow";
  context.subscriptions.push(
    status,
    listenWrapped(workspace.onDidChangeTextDocument, onDidChangeTextDocument),
    listenWrapped(
      window.onDidChangeTextEditorSelection,
      onDidChangeTextEditorSelection,
    ),
    listenWrapped(
      window.onDidChangeActiveTextEditor,
      onDidChangeActiveTextEditor,
    ),
  );
}

Modules.register(activate);
