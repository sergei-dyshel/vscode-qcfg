import { RootLogger } from "@sergei-dyshel/node/logging";
import { assert, assertNotNull } from "@sergei-dyshel/typescript/error";
import { removePrefix } from "@sergei-dyshel/typescript/string";
import { readdir } from "node:fs/promises";
import { join, parse } from "node:path";
import type {
  Edit,
  Tree,
  Point as TreeSitterPoint,
  Range as TreeSitterRange,
} from "web-tree-sitter";
import { Language, Parser, Node as SyntaxNode } from "web-tree-sitter";
import { perfTimerify } from "@sergei-dyshel/node/performance";

const logger = RootLogger.get();

export { SyntaxNode };

export type SyntaxTree = Tree & { version: number };
export type SyntaxTreeEdit = Edit;

const MAX_PARSE_TIMEOUT_MS = 5000; // 5 seconds

export type SyntaxNodeType =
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

export namespace TreeSitter {
  export class Language {
    private promise?: Promise<void>;
    private parser?: Parser;

    constructor(private readonly id: string) {}

    get didLoad() {
      return this.parser !== undefined;
    }

    get isLoading() {
      return this.promise !== undefined && this.parser === undefined;
    }

    async load() {
      this.promise ??= createParser(this.id).then((p) => {
        this.parser = p;
      });
      return this.promise;
    }

    parse(
      text: string,
      options?: { prevTree?: SyntaxTree; timeoutMillis?: number },
    ) {
      assert(this.didLoad, `Language "${this.id}" not loaded yet`);
      const timeoutMs = options?.timeoutMillis ?? MAX_PARSE_TIMEOUT_MS;
      const tree = parseTimed(text, this.parser!, options?.prevTree, timeoutMs);
      return tree;
    }
  }

  export type Point = TreeSitterPoint;
  export type Range = TreeSitterRange;

  function assertInitialized() {
    assertNotNull(langRoot);
  }

  /**
   * Tree-Sitter WASM binding create new node on each function/property call so
   * direct comparison is not possible
   */
  export function sameNode(
    node1: SyntaxNode | undefined | null,
    node2: SyntaxNode | undefined | null,
  ) {
    return node1?.id === node2?.id;
  }

  export async function init(mainWasmDir: string, langRootDir: string) {
    await Parser.init({
      locateFile: (scriptName: string, _scriptDirectory: string) =>
        join(mainWasmDir, scriptName),
    });
    langRoot = langRootDir;
    const langFiles = await readdir(langRoot);
    for (const file of langFiles) {
      const id = removePrefix(parse(file).name, "tree-sitter-");
      languages[id] = new Language(id);
    }
  }

  export function supportedLanguages(): readonly string[] {
    return Object.keys(languages);
  }

  export function languageSupported(id: string) {
    assertInitialized();
    return id in languages;
  }

  export function language(id: string) {
    assert(languageSupported(id), `Language "${id}" not supported`);
    return languages[id];
  }

  export function syntaxNodePrototype(node: SyntaxNode) {
    return Object.getPrototypeOf(node) as typeof SyntaxNode.prototype;
  }
}

let langRoot: string | undefined;
const languages: Record<string, TreeSitter.Language> = {};

async function createParser(language: string) {
  const start = Date.now();
  const lang = await Language.load(
    join(langRoot!, `tree-sitter-${language}.wasm`),
  );
  logger.info(
    `Loading language "${language}" took ${
      (Date.now() - start) / 1000
    } seconds`,
  );
  const parser = new Parser();
  parser.setLanguage(lang);
  return parser;
}

function treeSitterParse(
  text: string,
  parser: Parser,
  prevTree?: SyntaxTree,
  timeoutMs?: number,
) {
  try {
    // using TSInput function gives much worse performance
    const start = performance.now();
    const tree = parser.parse(text, prevTree, {
      progressCallback: () =>
        timeoutMs && performance.now() - start >= timeoutMs,
    });
    if (tree === null) throw new Error("Timeout when parsing");
    return tree;
  } catch (err) {
    throw new Error("TreeSitter parse error", { cause: err });
  }
}

const parseTimed = perfTimerify(treeSitterParse);

export function nodeToObject(node: SyntaxNode): Record<string, unknown> {
  const range = `[${node.startPosition.row}, ${node.startPosition.column}] - [${node.endPosition.row}, ${node.endPosition.column}]`;
  return {
    type: node.type,
    range,
    children: node.namedChildren.map((child) => nodeToObject(child!)),
  };
}

export function nodeCompare(node: SyntaxNode, other: SyntaxNode): boolean {
  return (
    node.text === other.text &&
    node.type === other.type &&
    node.startIndex === other.startIndex &&
    node.endIndex === other.endIndex &&
    node.childCount === other.childCount &&
    node.children.every((child, index) =>
      nodeCompare(child!, other.child(index)!),
    )
  );
}
