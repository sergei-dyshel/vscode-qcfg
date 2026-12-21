import { stringify } from "@sergei-dyshel/typescript";
import { assert } from "@sergei-dyshel/typescript/error";
import { ellipsize } from "@sergei-dyshel/typescript/string";
import { Commands, Modules, rangeAsSelection } from "@sergei-dyshel/vscode";
import { listen } from "@sergei-dyshel/vscode/error-handling";
import type { Node, Tree } from "@sergei-dyshel/vscode/tree-sitter";
import { lastNamedChild } from "@sergei-dyshel/vscode/tree-sitter";
import type {
  ExtensionContext,
  Range,
  TextDocument,
  TextEditorSelectionChangeEvent,
  TreeItemLabel,
} from "vscode";
import { window } from "vscode";
import { configuration } from "../../library/configuration";
import { baseCommandsMetadata } from "../common";
import type { SyntaxTreeUpdatedEvent } from "./syntaxTree";
import { nodeRange, onSyntaxTreeUpdated, SyntaxTrees } from "./syntaxTree";
import type { TreeNode, TreeProvider } from "./treeView";
import { QcfgTreeView, StaticTreeNode } from "./treeView";

const ELLIPSIZE_LEN = 20;

const treeProvider: TreeProvider = {
  getTrees() {
    const editor = window.activeTextEditor;
    if (!editor || !SyntaxTrees.isDocumentSupported(editor.document)) {
      currentRoot = undefined;
      return [];
    }
    const document = editor.document;
    const tree = SyntaxTrees.get(document);
    // `rootNode()` returns a new object on every call, the tree does not
    if (currentRoot?.tree !== tree) {
      if (rootCache.has(document)) currentRoot = rootCache.get(document)!;
      else {
        currentRoot = new SyntaxTreeViewNode(tree.rootNode(), document, tree);
        rootCache.set(document, currentRoot);
      }
    }
    return [currentRoot];
  },
  getMessage() {
    const editor = window.activeTextEditor;
    if (!editor) return "No editor opened";
    const document = editor.document;
    if (!SyntaxTrees.isDocumentSupported(document))
      return `Language ${document.languageId} is not supported`;
    return "";
  },
  getTitle() {
    return "syntax";
  },
  onDidChangeSelection(nodes_: readonly TreeNode[]) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- the view passes back the nodes this provider created
    const nodes = nodes_ as SyntaxTreeViewNode[];
    const editor = window.activeTextEditor;
    if (!editor) return;
    editor.selections = nodes.map((node) =>
      rangeAsSelection(nodeRange(node.syntaxNode, node.document)),
    );
    editor.revealRange(editor.selection);
  },
  onDidChangeVisibility(visible: boolean) {
    if (!visible || !currentRoot) return;
  },
};

let currentRoot: SyntaxTreeViewNode | undefined;
const rootCache = new WeakMap<TextDocument, SyntaxTreeViewNode>();

function buildNodeLabel(
  node: Node,
  document: TextDocument,
): TreeItemLabel | string {
  const name = buildNodeName(node, document);
  if (!name) return node.kind();
  return { label: `${name} (${node.kind()})`, highlights: [[0, name.length]] };
}

/** Kinds of the nodes that {@link buildNodeName} recognizes. */
type KnownNodeKind =
  | "identifier"
  | "declaration"
  | "function_definition"
  | "decorated_definition"
  | "class_definition"
  | "preproc_include"
  | "system_lib_string"
  | "string_literal"
  | "scoped_identifier"
  | "namespace_identifier"
  | "function_declarator"
  | "number_literal"
  | "type_qualifier"
  | "primitive_type"
  | "type_identifier"
  | "template_type"
  | "scoped_type_identifier"
  | "type_descriptor"
  | "object" // typescript
  | "storage_class_specifier";

/**
 * Build the name of a syntax node for its label from its identifier or text.
 */
/* eslint-disable unicorn/no-useless-recursion -- recursion descends only a few levels of the syntax tree */
function buildNodeName(node: Node, document: TextDocument): string | undefined {
  const lang = document.languageId;
  const kind = node.kind() as KnownNodeKind;
  const first = node.namedChild(0);
  const firstKind = first?.kind() as KnownNodeKind | undefined;
  const text = () => document.getText(nodeRange(node, document));
  if (lang === "python") {
    const last = lastNamedChild(node);
    if (
      kind === "decorated_definition" &&
      last &&
      (last.kind() as KnownNodeKind) === "function_definition"
    )
      return buildNodeName(last, document);
    if (
      first &&
      firstKind === "identifier" &&
      (kind === "function_definition" || kind === "class_definition")
    ) {
      return document.getText(nodeRange(first, document));
    }
  } else if (lang === "c" || lang === "cpp") {
    return buildCNodeName(node, document, kind, first, firstKind, text);
  }
  return buildGenericNodeName(kind, text);
}
/* eslint-enable unicorn/no-useless-recursion */

/**
 * Build the name of a C or C++ node from the child that names it, or its text.
 */
function buildCNodeName(
  node: Node,
  document: TextDocument,
  kind: KnownNodeKind,
  first: Node | null,
  firstKind: KnownNodeKind | undefined,
  text: () => string,
): string | undefined {
  switch (kind) {
    case "system_lib_string":
      return text();
    case "preproc_include":
      if (first) return buildNodeName(first, document);
      break;
    case "function_definition":
    case "declaration":
      for (let i = 0; i < Math.min(node.namedChildCount(), 3); ++i) {
        const child = node.namedChild(i)!;
        if ((child.kind() as KnownNodeKind) === "function_declarator")
          return buildNodeName(child, document);
      }
      break;
    case "function_declarator":
      if (
        first &&
        (firstKind === "scoped_identifier" || firstKind === "identifier")
      )
        return buildNodeName(first, document);
      break;
    default:
      /**
       * BUG: a C or C++ node of a kind this switch leaves out, such as the
       * `identifier` a `function_declarator` descends into, gets no name, as
       * this skips the generic kinds; `break` here to fall through to them.
       */
      return undefined;
  }
  return buildGenericNodeName(kind, text);
}

/**
 * Build the name of a node of a kind whose text is its name, in any language.
 */
function buildGenericNodeName(
  kind: KnownNodeKind,
  text: () => string,
): string | undefined {
  switch (kind) {
    case "string_literal":
      return ellipsize(text(), ELLIPSIZE_LEN);
    case "identifier":
    case "namespace_identifier":
    case "number_literal":
    case "type_qualifier":
    case "type_identifier":
    case "primitive_type":
    case "type_descriptor":
    case "storage_class_specifier":
      return text();
    case "scoped_identifier":
    case "template_type":
    case "scoped_type_identifier":
      return ellipsize(text(), ELLIPSIZE_LEN);
    default:
      return undefined;
  }
}

class SyntaxTreeViewNode extends StaticTreeNode {
  constructor(
    public syntaxNode: Node,
    readonly document: TextDocument,
    /** Tree of the node, by which the view tells that the tree changed. */
    readonly tree: Tree,
  ) {
    super(buildNodeLabel(syntaxNode, document));
    assert(syntaxNode.isNamed());
    if (syntaxNode.namedChildCount() > 0) this.setCollapsed();
    this.treeItem.id = this.calcId();
  }

  private calcId(): string {
    const editor = window.activeTextEditor;
    if (!editor) return "";
    const document = editor.document;
    const range = nodeRange(this.syntaxNode, this.document);
    const obj = {
      document: stringify(document),
      kind: this.syntaxNode.kind(),
      range: stringify(range),
    };
    return stringify(obj);
  }

  override get children(): SyntaxTreeViewNode[] {
    const count = this.syntaxNode.namedChildCount();
    if (count > 0 && super.children.length === 0) {
      for (let i = 0; i < count; ++i)
        this.addChild(
          new SyntaxTreeViewNode(
            this.syntaxNode.namedChild(i)!,
            this.document,
            this.tree,
          ),
        );
    }
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- only this getter adds children
    return super.children as SyntaxTreeViewNode[];
  }
}

function onTreeUpdated(event: SyntaxTreeUpdatedEvent) {
  rootCache.delete(event.document);
  if (QcfgTreeView.isCurrentProvider(treeProvider)) QcfgTreeView.refresh();
}

function onTextEditorChanged() {
  if (!QcfgTreeView.isCurrentProvider(treeProvider)) return;
  QcfgTreeView.refresh();
}

async function selectAndRememberNode(node: SyntaxTreeViewNode, focus = false) {
  await QcfgTreeView.revealTree(node, { focus, select: true });
}

async function onSelectionChanged(event: TextEditorSelectionChangeEvent) {
  if (
    !QcfgTreeView.isCurrentProvider(treeProvider) ||
    !QcfgTreeView.isVisible() ||
    !SyntaxTrees.isDocumentSupported(event.textEditor.document)
  )
    return;
  const roots = await treeProvider.getTrees();
  if (!roots || roots.length === 0) return;
  // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- this provider creates every root
  const root = roots[0] as SyntaxTreeViewNode;
  const node = findContainingNode(root, event.textEditor.selection);
  if (node) await selectAndRememberNode(node);
}

function findContainingNode(
  node: SyntaxTreeViewNode,
  selection: Range,
): SyntaxTreeViewNode | undefined {
  if (!nodeRange(node.syntaxNode, node.document).contains(selection)) return;
  for (const child of node.children) {
    const descendant = findContainingNode(child, selection);
    if (descendant) return descendant;
  }
  return node;
}

@Commands.Global({ ...baseCommandsMetadata, nameInfix: "syntaxTree" })
export class SyntaxTreeViewCommands {
  @Commands.GlobalCommand({ title: "Show syntax tree in side panel" })
  static async show() {
    QcfgTreeView.setProvider(treeProvider);
    await treeProvider.getTrees();
    if (!currentRoot) return;
    const node = findContainingNode(
      currentRoot,
      window.activeTextEditor!.selection,
    );
    if (node) await selectAndRememberNode(node, true /* focus */);
  }
}

function activate(context: ExtensionContext) {
  context.subscriptions.push(
    listen(window.onDidChangeActiveTextEditor, onTextEditorChanged),
    listen(window.onDidChangeTextEditorSelection, onSelectionChanged),
    listen(onSyntaxTreeUpdated, onTreeUpdated),
    // the setting decides whether the document of the editor has a tree
    configuration.treeSitter.languages.onDidChange(onTextEditorChanged),
  );
}

Modules.register(activate);
