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
import { When } from "@sergei-dyshel/vscode/when";
import type {
  ExtensionContext,
  Selection,
  StatusBarItem,
  TextDocumentChangeEvent,
  TextEditor,
  TextEditorSelectionChangeEvent,
} from "vscode";
import { Range, window, workspace } from "vscode";
import type { SyntaxNode, SyntaxTree } from "../../library/treeSitter";
import { TreeSitter } from "../../library/treeSitter";
import { baseCommandsMetadata } from "../common";
import { RangeDecorator } from "../utils/decoration";
import { setStatusBarErrorBackground } from "../utils/statusBar";
import { listenAsyncWrapped } from "./exception";
import { Modules } from "./module";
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
    public start: SyntaxNode,
    public end: SyntaxNode,
    public isReversed = false,
  ) {
    assert(TreeSitter.sameNode(start.parent, end.parent));
    assert(start.parent !== null);
  }

  static directed(anchor: SyntaxNode, active: SyntaxNode) {
    if (anchor.startIndex > active.startIndex)
      return new SelectedNodes(active, anchor, true /* isReversed */);
    return new SelectedNodes(anchor, active);
  }

  get parent(): SyntaxNode {
    return this.start.parent!;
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
    return new Range(nodeStart(this.start), nodeStart(this.end));
  }

  get selection(): Selection {
    return rangeAsSelection(this.range, this.isReversed);
  }

  get isSingle() {
    return TreeSitter.sameNode(this.start, this.end);
  }

  get single() {
    if (this.isSingle) return this.start;
    return undefined;
  }
}

interface Context {
  editor: TextEditor;
  tree: SyntaxTree;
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
  root: SyntaxNode,
  range: Range,
  strict = false,
): SyntaxNode | undefined {
  if (nodeRange(root).isEqual(range)) {
    if (strict) return undefined;
    return root;
  }
  for (let i = 0; i < root.childCount; ++i) {
    const child = root.child(i)!;
    const foundInChild = findContainingNode(child, range, strict);
    if (foundInChild) return foundInChild;
  }
  if (nodeRange(root).contains(range)) return root;
  return undefined;
}

function inferSelectedNodes(
  root: SyntaxNode,
  selection: Selection,
): SelectedNodes | undefined {
  let parent = findContainingNode(root, selection, true /* strict */);
  if (!parent) return;
  if (parent.childCount === 0) {
    if (parent.parent) parent = parent.parent;
    else return;
  }

  let firstItem: SyntaxNode | undefined;
  let lastItem: SyntaxNode | undefined;
  for (let i = 0; i < parent.namedChildCount; ++i) {
    const child = parent.namedChild(i)!;
    if (!firstItem && selection.start.isBeforeOrEqual(nodeEnd(child)))
      firstItem = child;
    if (selection.end.isAfterOrEqual(nodeStart(child))) {
      lastItem = child;
    } else if (selection.end.isBefore(nodeStart(child))) {
      break;
    }
  }
  if (!firstItem || !lastItem) return;
  return new SelectedNodes(firstItem, lastItem, selection.isReversed);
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

function adjacentSibling(node: SyntaxNode, reversed: boolean) {
  const adj = reversed ? node.previousNamedSibling : node.nextNamedSibling;
  return adj ?? node;
}

function terminalSibling(node: SyntaxNode, reversed: boolean) {
  // faster would be to go to parent and this loop also covers the case where
  // there is no parent
  let adj = adjacentSibling(node, reversed);
  while (adj !== node) {
    node = adj;
    adj = adjacentSibling(node, reversed);
  }
  return adj;
}

function getSibling(node: SyntaxNode, reversed: boolean, terminal: boolean) {
  return terminal
    ? terminalSibling(node, reversed)
    : adjacentSibling(node, reversed);
}

const LIST_PARENT_TYPES = new Set([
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

function isListParent(node: SyntaxNode) {
  return LIST_PARENT_TYPES.has(node.type);
}

function isListItem(node: SyntaxNode) {
  return !node.parent || isListParent(node.parent);
}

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
  const selectedNodes = inferSelectedNodes(tree.rootNode, selection);
  assertNotNull(selectedNodes, "Could not infer tree nodes from selection");
  context = {
    editor,
    tree,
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
  parentDecorator().decorate(editor, [nodeRange(parent)]);
  siblingDecorator().decorate(
    editor,
    parent.namedChildren.map((child) => nodeRange(child!)),
  );
}

function validateContext(
  someContext: Context | undefined,
): asserts someContext is NonNullable<Context> {
  const editor = getActiveTextEditor();
  assert(editor.selections.length === 1);
  const { document, selection } = editor;
  assertNotNull(someContext);
  assertNotNull(someContext.editor === editor);
  assertNotNull(someContext.tree.version === document.version);
  assertNotNull(selection.isEqual(someContext.selectedNodes.range));
}

export async function onSelectionChanged(
  event: TextEditorSelectionChangeEvent,
) {
  if (
    !context ||
    event.textEditor !== context.editor ||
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

function selectNodeAndDecorate(node: SyntaxNode) {
  selectNodesAndDecorate(new SelectedNodes(node, node));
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
      context.selectedNodes.parent !== context.tree.rootNode,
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
    const firstChild = node.firstNamedChild;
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
    let node: SyntaxNode | null = context.selectedNodes.parent;
    while (node && !isListItem(node)) {
      node = node.parent;
    }
    checkNotNull(node, "Could not find parent list item");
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
    await swapRanges(editor, nodeRange(sibling), selectedNodes.range);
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
    listenAsyncWrapped(
      window.onDidChangeTextEditorSelection,
      onSelectionChanged,
    ),
    listenAsyncWrapped(
      workspace.onDidChangeTextDocument,
      async (_: TextDocumentChangeEvent) => exitMode(),
    ),
  );
}

Modules.register(activate);
