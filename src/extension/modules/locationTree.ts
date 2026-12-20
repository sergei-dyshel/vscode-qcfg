import { MultiDictionary } from "@buzz-dee/typescript-collections";
import { stringify } from "@sergei-dyshel/typescript";
import { removeFirst } from "@sergei-dyshel/typescript/array";
import { asInstanceOf, assert } from "@sergei-dyshel/typescript/error";
import { DefaultMap } from "@sergei-dyshel/typescript/map";
import { URI } from "@sergei-dyshel/vscode";
import { reportAsyncErrors } from "@sergei-dyshel/vscode/error-handling";
import { join, sep } from "node:path";
import type { ExtensionContext, Location, TextDocument } from "vscode";
import { ThemeIcon, Uri, window, workspace } from "vscode";
import { documentRangePreview } from "../utils/document";
import { mapSomeAsyncAndZip } from "./async";
import { LiveLocation } from "./liveLocation";
import { Modules } from "@sergei-dyshel/vscode";
import type { TreeNode, TreeProvider } from "./treeView";
import { QcfgTreeView, StaticTreeNode } from "./treeView";

/**
 * File node with its relative path inside workspace folder (or absolute if
 * outside of the folder)
 */
type FileInFolder = [path: string, node: FileNode];

/** Populate location side panel with given locations */
export async function setPanelLocations(
  message: string,
  locations: readonly Location[],
  reveal = true,
) {
  currentTrees = await nodesFromLocations(locations, { setId: true });
  currentMessage = message;
  QcfgTreeView.setProvider(locationTreeProvider);
  if (reveal)
    await QcfgTreeView.revealTree(undefined, { select: false, focus: false });
}

export type LocationGroup = [label: string, locations: Location[]];

/** Populate location side panel with named groups of locations */
export async function setPanelLocationGroups(
  message: string,
  groups: LocationGroup[],
  reveal = true,
) {
  const nodes: StaticTreeNode[] = [];
  for (const group of groups) {
    const node = new StaticTreeNode(group[0]);
    node.addChildren(await nodesFromLocations(group[1], { setId: false }));
    nodes.push(node);
  }
  currentTrees = nodes;
  currentMessage = message;
  QcfgTreeView.setProvider(locationTreeProvider);
  if (reveal)
    await QcfgTreeView.revealTree(undefined, { select: false, focus: false });
}

// private

/** Options for creating location tree nodes */
interface LocationTreeOptions {
  /**
   * Set file/directory/location node ID.
   *
   * Should be false there is going to be multiple nodes for same file/dir/loc,
   * e.g. multiple location groups.
   */
  setId?: boolean;
}

/**
 * Build the location trees, nested by workspace folder, directory and file.
 */
async function nodesFromLocations(
  locations: readonly Location[],
  options: LocationTreeOptions,
) {
  const dict = new MultiDictionary<Uri, Location>();
  const fileNodes: FileNode[] = [];
  for (const loc of locations) dict.setValue(loc.uri, loc);

  // pre-open all text documents, may it's not needed
  const documents = new Map<Uri, TextDocument>(
    await mapSomeAsyncAndZip(dict.keys(), (uri) =>
      workspace.openTextDocument(uri),
    ),
  );

  // convert all locations to nodes and make them children of file nodes
  for (const uri of dict.keys()) {
    const fileNode = new FileNode(uri, options);
    fileNodes.push(fileNode);
    for (const loc of dict.getValue(uri)) {
      const locNode = new LocationNode(loc, documents.get(uri)!, options);
      fileNode.addChild(locNode);
    }
  }

  // group all files by respective workspace folder (use name as index)
  // use "" for files which are outside of workspace
  const NOT_IN_WORKSPACE = "";
  const wsFolderToFiles = new DefaultMap((_: string) => [] as FileInFolder[]);
  for (const file of fileNodes) {
    const folder = workspace.getWorkspaceFolder(file.uri);
    if (folder) {
      const relPath = workspace.asRelativePath(
        file.uri,
        false /* includeWorkspaceFolder */,
      );
      wsFolderToFiles.get(folder.name).push([relPath, file]);
    } else {
      wsFolderToFiles.get(NOT_IN_WORKSPACE).push([file.fsPath, file]);
    }
  }

  const allNodes: StaticTreeNode[] = [];

  // first push tree for files not in workspace
  if (wsFolderToFiles.has(NOT_IN_WORKSPACE)) {
    const nodes = TreeBuilder.buildDirHierarchy(
      wsFolderToFiles.get(NOT_IN_WORKSPACE),
      // IMPROVE: support non-file workspaces
      Uri.file("/"),
      options,
    );
    sortNodes(nodes);
    allNodes.push(...nodes);
  }

  // push tree per workspace folder in the same order as ws folders
  for (const folder of workspace.workspaceFolders!) {
    if (!wsFolderToFiles.has(folder.name)) continue;
    const nodes = TreeBuilder.buildDirHierarchy(
      wsFolderToFiles.get(folder.name),
      folder.uri,
      options,
    );
    sortNodes(nodes);
    const folderNode = new DirNode(folder.uri, folder.name, options);
    folderNode.addChildren(nodes);
    allNodes.push(folderNode);
  }
  return allNodes;
}

function sortNodes(nodes: StaticTreeNode[]) {
  StaticTreeNode.sortNodesRecursively(nodes, (a, b) => {
    if (a instanceof LocationNode && b instanceof LocationNode)
      return a.line - b.line;
    if (a instanceof DirNode && b instanceof FileNode) return -1;
    if (a instanceof FileNode && b instanceof DirNode) return 1;
    return asInstanceOf(a, UriNode).fsPath.localeCompare(
      asInstanceOf(b, UriNode).fsPath,
    );
  });
}

namespace TreeBuilder {
  type Tree = FileNode | Forest;
  type Forest = Map<string, Tree>;

  function createForest() {
    return new Map<string, Tree>();
  }

  function insert(forest: Forest, components: string[], file: FileNode) {
    if (components.length === 1) {
      forest.set(components[0], file);
      return;
    }
    const comp = components.shift()!;
    const tree = forest.get(comp);
    if (tree === undefined) {
      const subforest = createForest();
      forest.set(comp, subforest);
      insert(subforest, components, file);
      return;
    }
    if (tree instanceof Map) {
      insert(tree, components, file);
      return;
    }
    throw new Error("Invalid type of tree");
  }

  export function buildDirHierarchy(
    files: FileInFolder[],
    root: Uri,
    options: LocationTreeOptions,
  ): StaticTreeNode[] {
    const forest = build(files);
    compress(forest);
    return convertToHierarchy(forest, "" /* prefix */, root, options).map(
      (root) => {
        root.provider = locationTreeProvider;
        return root;
      },
    );
  }

  function build(files: FileInFolder[]): Forest {
    const forest = createForest();
    for (const [filePath, node] of files) {
      const components = filePath.split(sep);
      // if (components[0] === "") components.shift();
      insert(forest, components, node);
    }
    return forest;
  }

  function compress(forest: Forest) {
    // eslint-disable-next-line unicorn/no-useless-spread -- the loop replaces entries of the forest it iterates over
    for (const entry of [...forest]) {
      const [comp, tree] = entry;
      if (!(tree instanceof Map)) continue;
      compress(tree);
      if (tree.size > 1) continue;

      const [subcomp, subtree] = tree.entries().next().value!;
      if (!(subtree instanceof Map)) continue;
      forest.delete(comp);
      forest.set(join(comp, subcomp), subtree);
    }
  }

  function convertToHierarchy(
    forest: Forest,
    prefix: string,
    root: Uri,
    options: LocationTreeOptions,
  ): StaticTreeNode[] {
    const nodes: StaticTreeNode[] = [];
    for (const [filePath, tree] of forest) {
      if (tree instanceof FileNode) nodes.push(tree);
      else {
        const fullPath = join(prefix, filePath);
        const dirNode = new DirNode(
          URI.appendPath(root, fullPath),
          // fix absolute paths to start with slash
          prefix === "" && root.path === "/" ? "/" + filePath : filePath,
          options,
        );
        dirNode.addChildren(convertToHierarchy(tree, fullPath, root, options));
        nodes.push(dirNode);
      }
    }
    return nodes;
  }
}

class UriNode extends StaticTreeNode {
  constructor(uri: Uri, label: string, options: LocationTreeOptions) {
    super(label);
    this.treeItem.resourceUri = uri;
    if (options.setId) this.treeItem.id = uri.fsPath;
    this.allowRemoval();
  }

  get uri() {
    return this.treeItem.resourceUri!;
  }

  get fsPath() {
    return this.uri.fsPath;
  }
}

class DirNode extends UriNode {
  constructor(uri: Uri, label: string, options: LocationTreeOptions) {
    super(uri, label, options);
    this.treeItem.iconPath = ThemeIcon.Folder;
    this.treeItem.label = label;
    this.setExpanded();
  }
}

class FileNode extends UriNode {
  constructor(uri: Uri, options: LocationTreeOptions) {
    super(uri, "", options);
    this.treeItem.iconPath = ThemeIcon.File;
    this.setExpanded();
  }
}

class LocationNode extends StaticTreeNode {
  constructor(
    loc: Location,
    document: TextDocument,
    options: LocationTreeOptions,
  ) {
    if (loc.range.isEmpty) {
      // empty range
      super("");
    } else {
      const [label, start, end] = documentRangePreview(document, loc.range);
      super({
        label,
        highlights: [[start, end]],
      });
    }
    /* TODO: use createLiveLocationAsync */
    this.location = LiveLocation.fromDocument(document, loc.range);
    this.location.register(() => {
      this.remove();
    }, true /* mergeOnReplace */);
    this.allowRemoval();
    if (options.setId) this.treeItem.id = stringify(loc);
  }

  async show() {
    await window.showTextDocument(this.location.uri, {
      selection: this.location.range,
      preserveFocus: true,
    });
  }

  get line() {
    return this.location.range.start.line;
  }

  location: LiveLocation;
}

const locationTreeProvider: TreeProvider = {
  getTrees() {
    return currentTrees;
  },
  getMessage() {
    return currentMessage;
  },
  getTitle() {
    return "locations";
  },
  removeNode(node_: TreeNode) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- the view passes back the nodes this provider created
    const node = node_ as StaticTreeNode;
    if (node.isRoot) {
      assert(removeFirst(currentTrees!, node));
      QcfgTreeView.treeChanged();
      return;
    }
    node.remove();
  },
  onDidChangeSelection(nodes_: readonly TreeNode[]) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- the view passes back the nodes this provider created
    const nodes = nodes_ as StaticTreeNode[];
    if (nodes.length !== 1) return;
    const node = nodes[0];
    if (node instanceof LocationNode) {
      reportAsyncErrors(node.show());
    }
  },
  onUnset() {
    if (!currentTrees) return;
    for (const root of currentTrees) {
      root.applyRecursively((node) => {
        if (!(node instanceof LocationNode)) return true;
        node.location.unregister();
        return true;
      });
    }
  },
};

function activate(_: ExtensionContext) {
  // TODO: remove if unused
}

Modules.register(activate);

let currentTrees: StaticTreeNode[] | undefined;
let currentMessage = "";
