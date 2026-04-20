import { stringify } from "@sergei-dyshel/typescript";
import { allIndexesOf } from "@sergei-dyshel/typescript/array";
import {
  Commands,
  getActiveTextEditor,
  showLogChannel,
} from "@sergei-dyshel/vscode";
import type {
  ExtensionContext,
  SemanticTokens,
  SemanticTokensLegend,
  TextDocument,
  Uri,
} from "vscode";
import { commands, Position, Range } from "vscode";
import { baseCommandsMetadata } from "../common";
import { logger } from "../logging";
import { Modules } from "./module";

/**
 * Convert integer to array of bits starting with LSB
 */
function numberToBitArray(x: number): Array<0 | 1> {
  return [...x.toString(2)].reverse().map((bit) => {
    if (bit === "0") return 0;
    if (bit === "1") return 1;
    throw new Error(
      `Invalid character in binary representation of ${x}: ${bit}`,
    );
  });
}

async function provideDocumentSemanticTokensLegend(uri: Uri) {
  return commands.executeCommand<SemanticTokensLegend>(
    "vscode.provideDocumentSemanticTokensLegend",
    uri,
  );
}

async function provideDocumentSemanticTokens(uri: Uri) {
  return commands.executeCommand<SemanticTokens>(
    "vscode.provideDocumentSemanticTokens",
    uri,
  );
}

interface DecodedToken {
  range: Range;
  text: string;
  type: string;
  modifiers: string[];
}

function decodeToken(
  document: TextDocument,
  tokens: SemanticTokens,
  index: number,
  legend: SemanticTokensLegend,
  prevToken?: DecodedToken,
): DecodedToken {
  const [deltaLine, deltaChar, length, tokenType, tokenModifiers] =
    tokens.data.slice(index, index + 5);

  let line = prevToken?.range.start.line ?? 0;
  let char = prevToken?.range.start.character ?? 0;

  line += deltaLine;
  if (deltaLine > 0) char = 0;
  char += deltaChar;

  const range = new Range(
    new Position(line, char),
    new Position(line, char + length),
  );

  const type = legend.tokenTypes[tokenType];
  const modifiers = allIndexesOf(numberToBitArray(tokenModifiers), 1).map(
    (i) => legend.tokenModifiers[i],
  );
  return {
    range,
    text: document.getText(range),
    type,
    modifiers,
  };
}

async function dumpSemanticTokens() {
  const editor = getActiveTextEditor();
  const uri = editor.document.uri;
  const legend = await provideDocumentSemanticTokensLegend(uri);
  const tokens = await provideDocumentSemanticTokens(uri);
  for (const token of decodeAllTokens(
    editor.document,
    tokens,
    legend,
    editor.selection,
  )) {
    const { text, type, modifiers } = token;
    logger.info(stringify({ text, type, modifiers }));
  }
  showLogChannel();
}

function decodeAllTokens(
  document: TextDocument,
  tokens: SemanticTokens,
  legend: SemanticTokensLegend,
  range?: Range,
): DecodedToken[] {
  let token: DecodedToken;
  const allTokens: DecodedToken[] = [];
  const docStart = new Position(0, 0);
  const docEnd = document.lineAt(document.lineCount - 1).range.end;
  for (let i = 0; i < tokens.data.length; i += 5) {
    token = decodeToken(document, tokens, i, legend, token!);
    if (token.range.end.isBeforeOrEqual(range?.start ?? docStart)) continue;
    if (token.range.start.isAfterOrEqual(range?.end ?? docEnd)) break;
    allTokens.push(token);
  }
  return allTokens;
}

@Commands.Global({ ...baseCommandsMetadata, nameInfix: "semanticHighlight" })
// eslint-disable-next-line @typescript-eslint/no-extraneous-class
export class SemanticHighlightCommands {
  @Commands.GlobalCommand({ title: "Dump semantic tokens on selection" })
  static async dump() {
    return dumpSemanticTokens();
  }
}

// eslint-disable-next-line @typescript-eslint/no-empty-function
function activate(_context: ExtensionContext) {}

Modules.register(activate);
