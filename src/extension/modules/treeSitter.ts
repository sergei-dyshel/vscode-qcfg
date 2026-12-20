import { lazyValue } from "@sergei-dyshel/typescript";
import {
  assert,
  assertNotNull,
  check,
  checkNotNull,
} from "@sergei-dyshel/typescript/error";
import {
  Commands,
  getActiveTextEditor,
  rangeAsSelection,
  reverseSelection,
} from "@sergei-dyshel/vscode";
import { listen } from "@sergei-dyshel/vscode/error-handling";
import { When } from "@sergei-dyshel/vscode/when";
import type {
  ExtensionContext,
  Selection,
  StatusBarItem,
  TextDocument,
  TextDocumentChangeEvent,
  TextEditor,
  TextEditorSelectionChangeEvent,
} from "vscode";
import { Range, window, workspace } from "vscode";
import type { Node, Tree } from "@sergei-dyshel/vscode/tree-sitter";
import {
  lastNamedChild,
  namedChildren,
  nextNamedSibling,
  previousNamedSibling,
  sameNode,
} from "@sergei-dyshel/vscode/tree-sitter";
import { baseCommandsMetadata } from "../common";
import { RangeDecorator } from "../utils/decoration";
import { setStatusBarErrorBackground } from "../utils/statusBar";
import { Modules } from "@sergei-dyshel/vscode";
import { nodeEnd, nodeRange, nodeStart, SyntaxTrees } from "./syntaxTree";
import { revealSelection, swapRanges } from "./textUtils";

const siblingDecorator = lazyValue(() =>
  RangeDecorator.bracketStyle({
    // TODO: use color conversion lib, candidates (both are typed):
    // https://www.npmjs.com/package/color-string
    // https://www.npmjs.com/package/color-convert
    color: "rgba(255, 255, 255, 0.50)",
    width: 2,
  }),
);

const parentDecorator = lazyValue(() =>
  RangeDecorator.bracketStyle({
    color: "rgba(255, 255, 0, 0.50)",
    width: 2,
  }),
);

class SelectedNodes {
  constructor(
    readonly document: TextDocument,
    public start: Node,
    public end: Node,
    public isReversed = false,
  ) {
    assert(sameNode(start.parent(), end.parent()));
    assert(start.parent() !== null);
  }

  static directed(document: TextDocument, anchor: Node, active: Node) {
    if (anchor.startByte() > active.startByte())
      return new SelectedNodes(document, active, anchor, true /* isReversed */);
    return new SelectedNodes(document, anchor, active);
  }

  get parent(): Node {
    return this.start.parent()!;
  }

  reverse() {
    this.isReversed = !this.isReversed;
  }

  get active() {
    return this.isReversed ? this.start : this.end;
  }

  get anchor() {
    return this.isReversed ? this.end : this.start;
  }

  get range(): Range {
    return new Range(
      nodeStart(this.start, this.document),
      nodeEnd(this.end, this.document),
    );
  }

  get selection(): Selection {
    return rangeAsSelection(this.range, this.isReversed);
  }

  get isSingle() {
    return sameNode(this.start, this.end);
  }

  get single() {
    if (this.isSingle) return this.start;
    return undefined;
  }
}

interface Context {
  editor: TextEditor;
  tree: Tree;

  /** Version of the document that the tree was parsed from. */
  version: number;
  selectedNodes: SelectedNodes;
  /** History of expanding to parent node */
  history: SelectedNodes[];
}

let context: undefined | Context;

function updateSelection() {
  const { editor, selectedNodes } = context!;
  editor.selection = selectedNodes.selection;
  revealSelection(editor);
}

export function findContainingNode(
  root: Node,
  range: Range,
  document: TextDocument,
  strict = false,
): Node | undefined {
  if (nodeRange(root, document).isEqual(range)) {
    if (strict) return undefined;
    return root;
  }
  for (let i = 0; i < root.childCount(); ++i) {
    const child = root.child(i)!;
    const foundInChild = findContainingNode(child, range, document, strict);
    if (foundInChild) return foundInChild;
  }
  if (nodeRange(root, document).contains(range)) return root;
  return undefined;
}

function inferSelectedNodes(
  root: Node,
  selection: Selection,
  document: TextDocument,
): SelectedNodes | undefined {
  let parent = findContainingNode(root, selection, document, true /* strict */);
  if (!parent) return;
  if (parent.childCount() === 0) {
    const grandParent = parent.parent();
    if (grandParent) parent = grandParent;
    else return;
  }

  let firstItem: Node | undefined;
  let lastItem: Node | undefined;
  for (const child of namedChildren(parent)) {
    if (!firstItem && selection.start.isBeforeOrEqual(nodeEnd(child, document)))
      firstItem = child;
    if (selection.end.isAfterOrEqual(nodeStart(child, document))) {
      lastItem = child;
    } else if (selection.end.isBefore(nodeStart(child, document))) {
      break;
    }
  }
  if (!firstItem || !lastItem) return;
  return new SelectedNodes(document, firstItem, lastItem, selection.isReversed);
}

function parseDirection(direction: string): {
  reversed: boolean;
  terminal: boolean;
} {
  switch (direction) {
    case "first":
      return { reversed: true, terminal: true };
    case "last":
      return { reversed: false, terminal: true };
    case "left":
      return { reversed: true, terminal: false };
    case "right":
      return { reversed: false, terminal: false };
    default:
      throw new Error(`Invalid direction: ${direction}`);
  }
}

function adjacentSibling(node: Node, reversed: boolean) {
  const adj = reversed ? previousNamedSibling(node) : nextNamedSibling(node);
  return adj ?? node;
}

function terminalSibling(node: Node, reversed: boolean) {
  const parent = node.parent();
  if (!parent) return node;
  const terminal = reversed ? parent.namedChild(0) : lastNamedChild(parent);
  // the node itself when it is the terminal one, as in `adjacentSibling`
  return terminal && !sameNode(terminal, node) ? terminal : node;
}

function getSibling(node: Node, reversed: boolean, terminal: boolean) {
  return terminal
    ? terminalSibling(node, reversed)
    : adjacentSibling(node, reversed);
}

const LIST_PARENT_KINDS = new Set([
  "statement_block",
  "arguments",
  "formal_paremeters",
  "array",
  "program",
  "module",
  "preproc_if",
  // 'function_definition', // only in python
  "compound_statement",
  "field_declaration_list",
  "declaration_list",
  "translation_unit",
  "parameter_list",
  "argument_list",
  "binary_expression",
  "source_file",
]);

function isListParent(node: Node) {
  return LIST_PARENT_KINDS.has(node.kind());
}

/**
 * Enter tree mode on the nodes inferred from the active editor's selection.
 */
export async function enterMode() {
  if (context) {
    return;
  }

  const editor = getActiveTextEditor();
  check(
    editor.selections.length === 1,
    "Tree mode does not support multiple selections",
  );

  const { document, selection } = editor;
  const tree = SyntaxTrees.get(document);
  const selectedNodes = inferSelectedNodes(
    tree.rootNode(),
    selection,
    document,
  );
  assertNotNull(selectedNodes, "Could not infer tree nodes from selection");
  context = {
    editor,
    tree,
    // the tree that `SyntaxTrees.get` returns is parsed from the document
    version: document.version,
    selectedNodes,
    history: [],
  };
  updateSelection();
  updateDecorations();
  await qcfgTreeMode.set();
  status!.show();
}

/** When moving up/down (or entering mode) update parent and sibling decorations */
function updateDecorations() {
  assertNotNull(context);
  const { editor, selectedNodes } = context;
  const parent = selectedNodes.parent;
  parentDecorator().decorate(editor, [nodeRange(parent, editor.document)]);
  siblingDecorator().decorate(
    editor,
    namedChildren(parent).map((child) => nodeRange(child, editor.document)),
  );
}

function validateContext(
  someContext: Context | undefined,
): asserts someContext is NonNullable<Context> {
  const editor = getActiveTextEditor();
  assert(editor.selections.length === 1);
  const { document, selection } = editor;
  assertNotNull(someContext);
  assert(someContext.editor === editor, "Tree mode is in another editor");
  assert(
    someContext.version === document.version,
    "Document changed in tree mode",
  );
  assert(
    selection.isEqual(someContext.selectedNodes.range),
    "Selection changed in tree mode",
  );
}

export async function onSelectionChanged(
  event: TextEditorSelectionChangeEvent,
) {
  if (
    event.textEditor !== context?.editor ||
    event.selections.length > 1 ||
    !event.selections[0].isEqual(context.selectedNodes.selection)
  )
    return exitMode();
}

export async function exitMode() {
  if (!context) return;

  parentDecorator().clear(context.editor);
  siblingDecorator().clear(context.editor);
  context = undefined;
  status!.hide();
  await qcfgTreeMode.unset();
}

function selectNodesAndDecorate(selection: SelectedNodes) {
  context!.selectedNodes = selection;
  updateSelection();
  updateDecorations();
}

function selectNodeAndDecorate(node: Node) {
  selectNodesAndDecorate(
    new SelectedNodes(context!.editor.document, node, node),
  );
}

let status: StatusBarItem | undefined;

export const qcfgTreeMode = new When.UserBooleanContext("qcfgTreeMode");
const treeModeWhen = When.and(When.editorTextFocus, qcfgTreeMode);

@Commands.Global({ ...baseCommandsMetadata, nameInfix: "treeMode" })
export class TreeModeCommands {
  @Commands.GlobalCommand({
    title: "Tree mode - enter",
    keybinding: {
      key: "cmd+k cmd+j",
      when: When.and(When.editorTextFocus, When.not(qcfgTreeMode)),
    },
  })
  static async enter() {
    return enterMode();
  }

  @Commands.GlobalCommand({
    title: "Tree mode - exit",
    commandPalette: treeModeWhen,
    keybinding: { key: "escape", when: treeModeWhen },
  })
  static async exit() {
    return exitMode();
  }

  @Commands.GlobalCommand({
    title: "Tree mode - reverse selection",
    commandPalette: false,
    keybinding: { key: "alt+enter", when: treeModeWhen },
  })
  static reverseSelection() {
    validateContext(context);
    const { editor, selectedNodes: selection } = context;
    selection.reverse();
    editor.selection = reverseSelection(editor.selection);
    revealSelection(editor);
  }

  @Commands.GlobalCommand({
    title: "Tree mode - select parent node",
    commandPalette: false,
    keybinding: { key: "up", when: treeModeWhen },
  })
  static selectParent() {
    validateContext(context);
    check(
      !sameNode(context.selectedNodes.parent, context.tree.rootNode()),
      "Can not select root node",
    );
    context.history.push(context.selectedNodes);
    selectNodeAndDecorate(context.selectedNodes.parent);
  }

  @Commands.GlobalCommand({
    title: "Tree mode - shrink selection",
    commandPalette: false,
    keybinding: { key: "down", when: treeModeWhen },
  })
  static shrink() {
    validateContext(context);
    const prevSelection = context.history.pop();
    if (prevSelection) {
      selectNodesAndDecorate(prevSelection);
      return;
    }
    const node = context.selectedNodes.single;
    checkNotNull(node, "Multiple nodes selected");
    const firstChild = node.namedChild(0);
    checkNotNull(firstChild, "Selected node has no children");
    selectNodeAndDecorate(firstChild);
  }

  @Commands.GlobalCommand({
    title: "Tree mode - select parent list item",
    commandPalette: false,
    keybinding: { key: "cmd+up", when: treeModeWhen },
  })
  static selectParentListItem() {
    validateContext(context);
    let node = context.selectedNodes.parent;
    let parent = node.parent();
    while (parent && !isListParent(parent)) {
      node = parent;
      parent = node.parent();
    }
    // the root has no parent to decorate, so tree mode cannot select it
    check(parent !== null, "Could not find parent list item");
    context.history.push(context.selectedNodes);
    selectNodeAndDecorate(node);
  }

  @Commands.GlobalCommand({
    title: "Tree mode - select sibling node (left/right/first/last)",
    commandPalette: false,
    when: treeModeWhen,
    keybinding: [
      { key: "left", args: "left" },
      { key: "right", args: "right" },
      { key: "cmd+left", args: "first" },
      { key: "cmd+right", args: "last" },
    ],
  })
  static selectSibling(direction: string) {
    const { reversed, terminal } = parseDirection(direction);
    validateContext(context);
    const { selectedNodes, history } = context;
    const { single, start, end } = selectedNodes;
    if (single) {
      const sibling = getSibling(single, reversed, terminal);
      check(sibling !== single, "Can not go in this direction");
      selectedNodes.start = sibling;
      selectedNodes.end = sibling;
      history.length = 0;
      updateSelection();
      return;
    }

    // if multiple nodes selected, select first/last one
    const node = reversed ? start : end;
    selectedNodes.start = node;
    selectedNodes.end = node;
    history.length = 0;
    updateSelection();
  }

  @Commands.GlobalCommand({
    title: "Tree mode - swap selected nodes left/right",
    commandPalette: false,
    when: treeModeWhen,
    keybinding: [
      { key: "cmd+alt+left", args: "left" },
      { key: "cmd+alt+right", args: "right" },
    ],
  })
  static async moveSelection(direction: string) {
    const reversed = direction === "left";
    validateContext(context);
    const { editor, selectedNodes } = context;
    const active = reversed ? selectedNodes.start : selectedNodes.end;
    const sibling = adjacentSibling(active, reversed);
    check(sibling !== active, "Can not move in this direction");
    await exitMode();
    await swapRanges(
      editor,
      nodeRange(sibling, editor.document),
      selectedNodes.range,
    );
    await enterMode();
  }

  @Commands.GlobalCommand({
    title:
      "Tree mode - extend selection to sibling node (left/right/first/last)",
    commandPalette: false,
    when: treeModeWhen,
    keybinding: [
      { key: "shift+left", args: "left" },
      { key: "shift+right", args: "right" },
      { key: "shift+cmd+left", args: "first" },
      { key: "shift+cmd+right", args: "last" },
    ],
  })
  static extendSelection(direction: string) {
    const { reversed, terminal } = parseDirection(direction);
    assertNotNull(context?.selectedNodes);
    const { selectedNodes, history } = context;
    const newActive = getSibling(selectedNodes.active, reversed, terminal);
    check(
      newActive !== selectedNodes.active,
      "Can not extend in this direction",
    );
    context.selectedNodes = SelectedNodes.directed(
      selectedNodes.document,
      selectedNodes.anchor,
      newActive,
    );
    history.length = 0;
    updateSelection();
  }
}

function activate(extContext: ExtensionContext) {
  status = window.createStatusBarItem("qcfgTreeMode");
  status.name = "qcfg: Tree mode";
  status.text = "Tree mode";
  setStatusBarErrorBackground(status);

  extContext.subscriptions.push(
    listen(window.onDidChangeTextEditorSelection, onSelectionChanged),
    listen(
      workspace.onDidChangeTextDocument,
      async (_: TextDocumentChangeEvent) => exitMode(),
    ),
  );
}

Modules.register(activate);
