import { str } from "@sergei-dyshel/typescript";
import { assertNotNull } from "@sergei-dyshel/typescript/error";
import {
  positionAsRange,
  positionToString,
  rangeStrictlyContains,
} from "@sergei-dyshel/vscode";
import { reportErrorsAndRethrow } from "@sergei-dyshel/vscode/error-handling";
import type { ExtensionContext, Position, Range, TextDocument } from "vscode";
import { languages, SelectionRange } from "vscode";
import type { SyntaxNode, SyntaxTree } from "../../library/treeSitter";
import { TreeSitter } from "../../library/treeSitter";
import { logger } from "../logging";
import { Modules } from "@sergei-dyshel/vscode";
import { nodeRange, SyntaxTrees } from "./syntaxTree";
import { trimInner } from "./textUtils";
import { findContainingNode } from "./treeSitter";

function computeSelectionRange(
  document: TextDocument,
  tree: SyntaxTree,
  position: Position,
): SelectionRange {
  let node: SyntaxNode | undefined | null = findContainingNode(
    tree.rootNode,
    positionAsRange(position),
  );
  assertNotNull(node);
  const ranges: Range[] = [];
  ranges.push(positionAsRange(position));
  while (node) {
    const inner = trimInner(document, nodeRange(node));
    if (
      rangeStrictlyContains(nodeRange(node), inner) &&
      rangeStrictlyContains(inner, ranges.at(-1)!)
    )
      ranges.push(inner);
    ranges.push(nodeRange(node));
    node = node.parent;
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
  extContext.subscriptions.push(
    languages.registerSelectionRangeProvider(TreeSitter.supportedLanguages(), {
      provideSelectionRanges: reportErrorsAndRethrow(provideSelectionRanges),
    }),
  );
}

Modules.register(activate);
