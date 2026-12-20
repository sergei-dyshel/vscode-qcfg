import { str } from "@sergei-dyshel/typescript";
import { assertNotNull } from "@sergei-dyshel/typescript/error";
import {
  DisposableHolder,
  Modules,
  positionAsRange,
  positionToString,
  rangeStrictlyContains,
} from "@sergei-dyshel/vscode";
import { reportErrorsAndRethrow } from "@sergei-dyshel/vscode/error-handling";
import type { ExtensionContext, Position, Range, TextDocument } from "vscode";
import { languages, SelectionRange } from "vscode";
import type { Node, Tree } from "@sergei-dyshel/vscode/tree-sitter";
import { configuration } from "../../library/configuration";
import { logger } from "../logging";
import { nodeRange, SyntaxTrees } from "./syntaxTree";
import { trimInner } from "./textUtils";
import { findContainingNode } from "./treeSitter";

/**
 * Compute the position's selection range from the syntax nodes enclosing it.
 */
function computeSelectionRange(
  document: TextDocument,
  tree: Tree,
  position: Position,
): SelectionRange {
  let node: Node | undefined | null = findContainingNode(
    tree.rootNode(),
    positionAsRange(position),
    document,
  );
  assertNotNull(node);
  const ranges: Range[] = [];
  ranges.push(positionAsRange(position));
  while (node) {
    const inner = trimInner(document, nodeRange(node, document));
    if (
      rangeStrictlyContains(nodeRange(node, document), inner) &&
      rangeStrictlyContains(inner, ranges.at(-1)!)
    )
      ranges.push(inner);
    ranges.push(nodeRange(node, document));
    node = node.parent();
  }

  logger.trace(
    str`Syntax-based selection range for ${positionToString(position)}: ${ranges}`,
  );

  const topSelRange = new SelectionRange(positionAsRange(position));
  let selRange = topSelRange;
  while (ranges.length > 0) {
    selRange.parent = new SelectionRange(ranges.shift()!);
    selRange = selRange.parent;
  }
  return topSelRange;
}

function provideSelectionRanges(document: TextDocument, positions: Position[]) {
  const tree = SyntaxTrees.get(document);
  return positions.map((pos) => computeSelectionRange(document, tree, pos));
}

function activate(extContext: ExtensionContext) {
  const provider = new DisposableHolder();
  extContext.subscriptions.push(
    provider,
    // the provider covers the language IDs of the setting at each change
    configuration.treeSitter.languages.onDidChange(
      () => {
        provider.set(
          languages.registerSelectionRangeProvider(
            SyntaxTrees.supportedLanguageIds(),
            {
              provideSelectionRanges: reportErrorsAndRethrow(
                provideSelectionRanges,
              ),
            },
          ),
        );
      },
      { initial: true },
    ),
  );
}

Modules.register(activate);
