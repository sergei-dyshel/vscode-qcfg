import { removeFirst } from "@sergei-dyshel/typescript/array";
import { assert, assertNotNull } from "@sergei-dyshel/typescript/error";
import { Commands, Modules } from "@sergei-dyshel/vscode";
import {
  listen,
  reportErrorsAndRethrow,
} from "@sergei-dyshel/vscode/error-handling";
import { BuiltinIcon } from "@sergei-dyshel/vscode/icon";
import { When } from "@sergei-dyshel/vscode/when";
import type {
  ExtensionContext,
  ProviderResult,
  TreeDataProvider,
  TreeItemLabel,
  TreeView,
  TreeViewExpansionEvent,
  TreeViewOptions,
  TreeViewSelectionChangeEvent,
  TreeViewVisibilityChangeEvent,
} from "vscode";
import {
  EventEmitter,
  TreeItem,
  TreeItemCollapsibleState,
  window,
} from "vscode";
import { baseCommandsMetadata } from "../common";
import { logger } from "../logging";

const VIEW_ID = "qcfgTreeView";

export const TREE_ITEM_REMOVABLE_CONTEXT = "removable";

export function activate(context: ExtensionContext) {
  const opts: TreeViewOptions<TreeNode> = {
    treeDataProvider,
    showCollapseAll: true,
  };
  treeView = window.createTreeView(VIEW_ID, opts);
  context.subscriptions.push(
    treeView,
    listen(
      treeView.onDidExpandElement,
      (event: TreeViewExpansionEvent<TreeNode>) => {
        event.element.onDidExpand?.();
      },
    ),
    listen(
      treeView.onDidCollapseElement,
      (event: TreeViewExpansionEvent<TreeNode>) => {
        event.element.onDidCollapse?.();
      },
    ),
    listen(
      treeView.onDidChangeSelection,
      (event: TreeViewSelectionChangeEvent<TreeNode>) => {
        if (currentProvider)
          currentProvider.onDidChangeSelection?.(event.selection);
      },
    ),
    listen(
      treeView.onDidChangeVisibility,
      (event: TreeViewVisibilityChangeEvent) => {
        if (currentProvider)
          currentProvider.onDidChangeVisibility?.(event.visible);
      },
    ),
  );
}

export interface TreeNode {
  getTreeItem: () => TreeItem | Thenable<TreeItem>;
  getChildren: () => ProviderResult<TreeNode[]>;
  getParent: () => ProviderResult<TreeNode>;
  onDidExpand?: () => void;
  onDidCollapse?: () => void;
  provider?: TreeProvider;
}

export interface TreeProvider {
  getTrees: () => ProviderResult<TreeNode[]>;
  getMessage?: () => string | undefined;
  getTitle?: () => string | undefined;
  removeNode?: (node: TreeNode) => void;
  onDidChangeSelection?: (nodes: readonly TreeNode[]) => void;
  onDidChangeVisibility?: (visible: boolean) => void;
  /** Called when provider becomes inactive, e.g. other provider is set */
  onUnset?: () => void;
}

export namespace QcfgTreeView {
  /** Set current provider of tree data */
  export function setProvider(provider: TreeProvider) {
    if (currentProvider !== provider) {
      if (currentProvider?.onUnset) currentProvider.onUnset();
      currentProvider = provider;
    }
    refresh();
  }

  /**
   * Trigger full refresh of tree
   *
   * Must be called when provider is changed.
   */
  export function refresh() {
    if (!currentProvider) return;
    onChangeEmitter.fire(undefined);
    if (currentProvider.getMessage)
      treeView.message = currentProvider.getMessage();
    if (currentProvider.getTitle) treeView.title = currentProvider.getTitle();
  }

  export function isCurrentProvider(provider: TreeProvider) {
    return currentProvider === provider;
  }

  export interface RevealOptions {
    select?: boolean;
    focus?: boolean;
    expand?: boolean | number;
  }

  // eslint-disable-next-line unicorn/prefer-options-parameter
  export async function revealTree(node?: TreeNode, options?: RevealOptions) {
    if (!node) {
      assertNotNull(currentProvider);
      const nodes = await currentProvider.getTrees();
      if (!nodes || nodes.length === 0) return;
      node = nodes[0];
    }
    return treeView.reveal(node, options);
  }

  export function isVisible() {
    return treeView.visible;
  }

  export function treeChanged(node?: TreeNode) {
    onChangeEmitter.fire(node);
  }
}

@Commands.ViewItem({
  ...baseCommandsMetadata,
  viewId: VIEW_ID,
})
export class StaticTreeNode implements TreeNode {
  constructor(label?: TreeItemLabel | string) {
    if (label) {
      this.treeItem = new TreeItem(label);
    } else {
      // TreeItem constructor does not accept undefined label but the class it
      this.treeItem = new TreeItem({ label: "" });
      this.treeItem.label = undefined;
    }
  }

  get isRoot() {
    return this.parent === undefined;
  }

  get isLeaf() {
    return this.children.length === 0;
  }

  addChild(child: StaticTreeNode) {
    assert(child.isRoot);
    child.parent_ = this;
    this.children_.push(child);
    if (this.treeItem.collapsibleState === TreeItemCollapsibleState.None)
      this.treeItem.collapsibleState = TreeItemCollapsibleState.Collapsed;
  }

  detachChildren(): StaticTreeNode[] {
    for (const child of this.children) child.parent_ = undefined;
    const ret = this.children_;
    this.children_ = [];
    return ret;
  }

  addChildren(children: StaticTreeNode[]) {
    for (const child of children) this.addChild(child);
  }

  applyRecursively(func: (_: StaticTreeNode) => boolean) {
    if (!func(this)) return;
    for (const child of this.children_) child.applyRecursively(func);
  }

  sortChildren(cmpFunc?: StaticTreeNode.Compare) {
    StaticTreeNode.sortNodes(this.children_, cmpFunc);
  }

  sortChildrenRecursively(cmpFunc?: StaticTreeNode.Compare) {
    for (const child of this.children) child.sortChildrenRecursively(cmpFunc);
    this.sortChildren(cmpFunc);
  }

  remove() {
    if (!this.parent) {
      this.provider!.removeNode!(this);
      return;
    }
    const parent = this.parent;
    this.parent_ = undefined;
    assert(removeFirst(parent.children_, this));
    if (parent.isLeaf) parent.remove();
    else onChangeEmitter.fire(parent);
  }

  readonly treeItem: TreeItem;
  get children(): StaticTreeNode[] {
    return this.children_;
  }

  get parent(): StaticTreeNode | undefined {
    return this.parent_;
  }

  allowRemoval() {
    this.treeItem.contextValue = TREE_ITEM_REMOVABLE_CONTEXT;
  }

  setExpanded() {
    this.treeItem.collapsibleState = TreeItemCollapsibleState.Expanded;
  }

  setCollapsed() {
    this.treeItem.collapsibleState = TreeItemCollapsibleState.Collapsed;
  }

  // interface implementation
  getTreeItem() {
    return this.treeItem;
  }

  getChildren() {
    return this.children;
  }

  getParent() {
    return this.parent;
  }

  @Commands.ViewItemCommand({
    title: "Remove",
    name: "qcfg.treeView.removeNode",
    icon: BuiltinIcon.CLOSE,
    when: When.viewItem.equals(TREE_ITEM_REMOVABLE_CONTEXT),
    enablement: When.and(
      When.view.equals(VIEW_ID),
      When.viewItem.equals(TREE_ITEM_REMOVABLE_CONTEXT),
    ),
  })
  removeNode() {
    assertNotNull(currentProvider);
    if (!currentProvider.removeNode)
      throw new Error(
        "TreeProvider with removable nodes must provide removeNode method",
      );
    currentProvider.removeNode(this);
  }

  @Commands.ViewItemCommand({
    title: "Expand",
    name: "qcfg.treeView.expandNode",
    icon: BuiltinIcon.EXPAND_ALL,
    enablement: When.view.equals(VIEW_ID),
  })
  async expandNode() {
    await treeView.reveal(this, { expand: 3 });
  }

  protected children_: StaticTreeNode[] = [];
  private parent_?: StaticTreeNode;
  provider?: TreeProvider;
}

function treeItemLabelToString(item: TreeItem): string {
  const label = item.label;
  if (typeof label === "string") return label;
  return label?.label ?? "";
}

export namespace StaticTreeNode {
  export type Compare = (a: StaticTreeNode, b: StaticTreeNode) => number;

  export function applyRecursively(
    nodes: StaticTreeNode[],
    func: (_: StaticTreeNode) => boolean,
  ) {
    for (const node of nodes) node.applyRecursively(func);
  }

  export function sortNodes(nodes: StaticTreeNode[], cmpFunc?: Compare) {
    nodes.sort(
      cmpFunc ??
        ((a, b) =>
          treeItemLabelToString(a.treeItem).localeCompare(
            treeItemLabelToString(b.treeItem),
          )),
    );
  }

  export function sortNodesRecursively(
    nodes: StaticTreeNode[],
    cmpFunc?: Compare,
  ) {
    for (const node of nodes) node.sortChildrenRecursively(cmpFunc);
    sortNodes(nodes, cmpFunc);
  }
}

// private

const onChangeEmitter = new EventEmitter<TreeNode | undefined>();

const treeDataProvider: TreeDataProvider<TreeNode> = {
  onDidChangeTreeData: onChangeEmitter.event,
  getTreeItem: reportErrorsAndRethrow(async (node: TreeNode) =>
    node.getTreeItem(),
  ),
  getChildren: reportErrorsAndRethrow(async (node?: TreeNode) => {
    if (node) return node.getChildren();
    if (currentProvider) {
      logger.debug("Refreshing the tree");
      return currentProvider.getTrees();
    }
    return undefined;
  }),
  getParent: reportErrorsAndRethrow(async (node: TreeNode) => node.getParent()),
};

let treeView: TreeView<TreeNode>;
let currentProvider: TreeProvider | undefined;

Modules.register(activate);
