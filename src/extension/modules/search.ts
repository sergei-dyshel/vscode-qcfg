import { arrayFirstOf } from "@sergei-dyshel/typescript/array";
import { assertNotNull, checkNotNull } from "@sergei-dyshel/typescript/error";
import { abbrevMatch } from "@sergei-dyshel/typescript/string";
import {
  Commands,
  locationEquals,
  Modules,
  PersistentStringQuickPick,
} from "@sergei-dyshel/vscode";
import { findInFiles } from "@sergei-dyshel/vscode/builtin-commands";
import { listen } from "@sergei-dyshel/vscode/error-handling";
import { When } from "@sergei-dyshel/vscode/when";
import { join } from "node:path";
import type {
  CancellationToken,
  CompletionContext,
  CompletionItemProvider,
  ExtensionContext,
  FindTextInFilesOptions2,
  GlobPattern,
  LocationLink,
  Position,
  TextDocument,
  TextSearchQuery,
  Uri,
} from "vscode";
import {
  commands,
  CompletionItem,
  CompletionItemKind,
  languages,
  Location,
  SnippetString,
  TextSearchMatch2,
  workspace,
} from "vscode";
import { configuration } from "../../library/configuration";
import { baseCommandsMetadata } from "../common";
import { logger } from "../logging";
import { resolveLocationLinks } from "../utils/document";
import { getCompletionPrefix } from "./documentUtils";
import { updateHistory } from "./history";
import {
  availableLanguageConfigs,
  getLanguageConfig,
  onLangConfigsReady,
} from "./language";
import {
  findPatternInParsedLocations,
  ParseLocationFormat,
  parseLocations,
} from "./parseLocations";
import { saveAndPeekSearch } from "./savedSearch";
import { Subprocess } from "./subprocess";
import { currentWorkspaceFolder, getCursorWordContext } from "./utils";

const todoConfig = configuration.todo;

export async function executeDefinitionProvider(uri: Uri, position: Position) {
  const locationOrLinks = await commands.executeCommand<
    Array<Location | LocationLink>
  >("vscode.executeDefinitionProvider", uri, position);

  return resolveLocationLinks(locationOrLinks);
}

export async function executeReferenceProvider(uri: Uri, position: Position) {
  return commands.executeCommand<Location[]>(
    "vscode.executeReferenceProvider",
    uri,
    position,
  );
}

export async function executeImplementationProvider(
  uri: Uri,
  position: Position,
) {
  return resolveLocationLinks(
    await commands.executeCommand<Array<Location | LocationLink>>(
      "vscode.executeImplementationProvider",
      uri,
      position,
    ),
  );
}

export async function executeDeclarationProvider(uri: Uri, position: Position) {
  return resolveLocationLinks(
    await commands.executeCommand<Array<Location | LocationLink>>(
      "vscode.executeDeclarationProvider",
      uri,
      position,
    ),
  );
}

/**
 * Find references which are not defintion/declaration/implementation
 */
export async function findProperReferences(
  uri: Uri,
  position: Position,
): Promise<Location[]> {
  const [refs, defs, decls, impls] = await Promise.all([
    executeReferenceProvider(uri, position),
    executeDefinitionProvider(uri, position),
    executeDeclarationProvider(uri, position),
    executeImplementationProvider(uri, position),
  ]);
  const removeRefs = [...defs, ...decls, ...impls];
  return refs.filter(
    (loc) =>
      undefined ===
      arrayFirstOf(removeRefs, (loc1) => locationEquals(loc, loc1)),
  );
}

export async function searchInFiles(
  query: TextSearchQuery,
  options: FindTextInFilesOptions2 = {},
) {
  const locations: Location[] = [];
  logger.debug(`Searching for "${query.pattern}"`);
  lastSearchInFilesArgs = [query, options];
  const result = workspace.findTextInFiles2(query, options);
  const matches = (await Array.fromAsync(result.results)).filter(
    (result) => result instanceof TextSearchMatch2,
  );
  for (const match of matches) {
    for (const range of match.ranges) {
      locations.push(new Location(match.uri, range.sourceRange));
    }
  }
  return locations;
}

let lastSearchInFilesArgs:
  | [query: TextSearchQuery, options: FindTextInFilesOptions2]
  | undefined = undefined;

function globPatternToString(pattern: GlobPattern) {
  if (typeof pattern === "string") return pattern;
  /**
   * RelativePattern. See
   * https://code.visualstudio.com/docs/editing/workspaces/multi-root-workspaces#_search
   * for explanation on how to search in specific folder in multi-root
   * workspace
   */
  const uri = pattern.baseUri;
  if (pattern.pattern === "**" || pattern.pattern === "")
    for (const folder of workspace.workspaceFolders ?? []) {
      /**
       * DEP: if pattern is different from `./<workspace-folder>`, it will
       * contain results from ignored files
       */
      if (folder.uri.fsPath === uri.fsPath) {
        return "./" + folder.name;
      }
    }
  const folder = workspace.getWorkspaceFolder(uri);
  if (folder) {
    const relPath = workspace.asRelativePath(
      uri,
      true /* includeWorkspaceFolder */,
    );
    return "./" + join(relPath, pattern.pattern);
  }
  return join(uri.fsPath, pattern.pattern);
}

async function openLastSearchInFilesInView() {
  checkNotNull(lastSearchInFilesArgs, "Did not search in files yet");
  const [query, options] = lastSearchInFilesArgs;

  await findInFiles({
    query: query.pattern,
    preserveCase: query.isCaseSensitive,
    isRegex: query.isRegExp,
    matchWholeWord: query.isWordMatch,
    filesToInclude: options.include?.map(globPatternToString).join(","),
    filesToExclude: options.exclude?.map(globPatternToString).join(","),
  });
}

async function searchTodos() {
  const folder = currentWorkspaceFolder();
  assertNotNull(folder);
  const qp = new PersistentStringQuickPick("todos", todoConfig.keywords.get());
  qp.options.canSelectMany = true;
  const filterCategories = await qp.selectMany();
  if (!filterCategories) return;
  const patterns = filterCategories.join("|");
  return saveAndPeekSearch(`To-do items ${patterns}`, async () => {
    const subproc = new Subprocess(`patterns='${patterns}' q-git-diff-todo`, {
      cwd: folder.uri.fsPath,
      allowedCodes: [0, 1],
    });
    const res = await subproc.wait();
    if (res.code === 1) {
      return [];
    }
    const parsedLocations = parseLocations(
      res.stdout,
      folder.uri.fsPath,
      ParseLocationFormat.VIMGREP,
    );
    const locsWithRanges = await findPatternInParsedLocations(
      parsedLocations,
      new RegExp(patterns),
    );
    return locsWithRanges;
  });
}

export async function searchWithCommand(
  type: string,
  searchFunc: (uri: Uri, location: Position) => Promise<Location[]>,
) {
  const ctx = getCursorWordContext();
  checkNotNull(ctx, "The cursor is not on word");
  return saveAndPeekSearch(
    `${type} of "${ctx.word}"`,
    async () => searchFunc(ctx.editor.document.uri, ctx.range.start),
    ctx.location,
  );
}

namespace TodoCompletion {
  function createItem(label: string, snippet: string) {
    const item = new CompletionItem(label, CompletionItemKind.Snippet);
    item.insertText = new SnippetString(snippet);
    item.sortText = String.fromCodePoint(0);
    return item;
  }

  function generateItems(
    languageId: string,
    category: string,
    items: CompletionItem[],
  ) {
    const langCfg = getLanguageConfig(languageId);
    if (!langCfg) return;
    const comment = langCfg.comments;
    if (!comment) return;
    if (comment.lineComment) {
      items.push(
        createItem(
          `${comment.lineComment} ${category}:`,
          `${comment.lineComment} ${category}: $0`,
        ),
      );
      return;
    }
    if (comment.blockComment) {
      const [start, end] = comment.blockComment;
      items.push(
        createItem(
          `${start} ${category}: ${end}`,
          `${start} ${category}: $0 ${end}`,
        ),
      );
    }
  }

  export const provider: CompletionItemProvider = {
    provideCompletionItems(
      document: TextDocument,
      position: Position,
      _: CancellationToken,
      __: CompletionContext,
    ): CompletionItem[] {
      const prefix = getCompletionPrefix(document, position);
      if (prefix === "") return [];
      const items: CompletionItem[] = [];
      const filtered = todoConfig.keywords
        .get()
        .filter((cat) => abbrevMatch(cat, prefix));
      for (const category of filtered)
        generateItems(document.languageId, category, items);
      return items;
    },
  };
}

async function peekTypeHierarchy() {
  await commands.executeCommand("editor.showTypeHierarchy");
  await commands.executeCommand("editor.showSubtypes");
}

function activate(context: ExtensionContext) {
  context.subscriptions.push(
    listen(onLangConfigsReady, () => {
      context.subscriptions.push(
        languages.registerCompletionItemProvider(
          availableLanguageConfigs(),
          TodoCompletion.provider,
        ),
      );
    }),
  );
}

@Commands.Global({ ...baseCommandsMetadata, nameInfix: "search" })
export class SearchCommands {
  @Commands.GlobalCommand({ title: "Open last search in Find in Files view" })
  static showLastInView() {
    return openLastSearchInFilesInView();
  }

  @Commands.GlobalCommand({
    title: "Search definitions",
    keybinding: {
      key: "cmd+d",
      when: When.and(When.editorHasDefinitionProvider, When.editorTextFocus),
    },
  })
  static async definitions() {
    return searchWithCommand("Definitions", executeDefinitionProvider);
  }

  @Commands.GlobalCommand({
    title: "Search references",
    keybinding: {
      key: "cmd+r",
      when: When.and(When.editorHasReferenceProvider, When.editorTextFocus),
    },
  })
  static async references() {
    return searchWithCommand("References", executeReferenceProvider);
  }

  @Commands.GlobalCommand({ title: "Search proper references" })
  static async properReferences() {
    return searchWithCommand("Proper references", findProperReferences);
  }

  @Commands.GlobalCommand({ title: "Search implementations" })
  static async implementations() {
    return searchWithCommand("Implementations", executeImplementationProvider);
  }

  @Commands.GlobalCommand({ title: "Search declarations" })
  static async declarations() {
    return searchWithCommand("Declarations", executeDeclarationProvider);
  }

  @Commands.GlobalCommand({ title: "search ToDos" })
  static todos() {
    return searchTodos();
  }
}

@Commands.Global({ ...baseCommandsMetadata, nameInfix: null })
export class SearchGlobalCommands {
  @Commands.GlobalCommand({ title: "Peek Type Hierarchy" })
  static showTypeHierarchy() {
    return updateHistory(peekTypeHierarchy());
  }

  @Commands.GlobalCommand({ title: "Peek Call Hierarchy" })
  static showCallHierarchy() {
    return updateHistory(commands.executeCommand("editor.showCallHierarchy"));
  }
}

Modules.register(activate);
