import { dedent } from "@sergei-dyshel/typescript/string";
import { zod } from "@sergei-dyshel/typescript/zod";
import { Config } from "@sergei-dyshel/vscode/config";
import {
  openPathExternalConfigProperty,
  openUriExternalConfigProperty,
} from "@sergei-dyshel/vscode/open-external";
import * as packageJson from "../../package.json";

export namespace Configuration {
  export namespace Git {
    export const linkSchema = zod.object({
      title: zod.string().describe("Description of Web link"),
      url: zod.string().describe("Web url"),
    });

    export const entrySchema = zod.object({
      remotes: zod.array(zod.string()).describe("List of remote patterns"),
      links: zod.array(linkSchema).describe("Description of Web link"),
    });

    export type Link = zod.infer<typeof linkSchema>;
    export type Entry = zod.infer<typeof entrySchema>;
  }

  export namespace ConfigRules {
    export const quickFixCodeActionsConfigSchema = zod.array(
      zod.union([zod.string(), zod.tuple([zod.string(), zod.number()])]),
    );

    export const ruleConfigSchema = zod.object({
      quickFixCodeActions: quickFixCodeActionsConfigSchema.optional(),
    });

    export const conditionSchema = zod.object({
      glob: zod
        .string()
        .optional()
        .describe("Glob pattern to match against file name."),
      language: zod.string().optional().describe("Language ID of file"),
    });

    export const ruleSchema = conditionSchema.merge(ruleConfigSchema);

    export type Condition = zod.infer<typeof conditionSchema>;
    export type RuleConfig = zod.infer<typeof ruleConfigSchema>;
    export type Rule = zod.infer<typeof ruleSchema>;
  }

  export namespace Tasks {
    export enum Reveal {
      FOCUS = "focus",
      YES = "yes",
      NO = "no",
    }

    const revealSchema = zod.nativeEnum(Reveal);

    export enum EndAction {
      NONE = "none",
      AUTO = "auto",
      HIDE = "hide",
      DISPOSE = "dispose",
      SHOW = "show",
      NOTIFY = "notify",
    }

    const endActionSchema = zod.nativeEnum(EndAction);

    export enum Flag {
      DEDICATED_PANEL = "dedicatedPanel",
      CLEAR = "clear",
      AUTO_RESTART = "autoRestart",
      REINDEX = "reindex",
      BACKGROUND = "background",

      /**
       * Open task terminal in a new window.
       *
       * Useful for starting TUIs that need full window.
       */
      NEW_WINDOW = "newWindow",

      /**
       * Build task.
       *
       * Build tasks are also always folder tasks.
       */
      BUILD = "build",

      /**
       * Multi-folder task.
       *
       * Running such task will run the task in all folders where it's
       * applicable.
       */
      MULTI = "multi",

      /** Notify on failure */
      NOTIFY_ON_FAILURE = "notifyOnFailure",

      /** Task is hidden when from pick list, i.e. can be run only directly */
      HIDDEN = "hidden",

      /** Task applies to any workspace folder (i.e. not current dir/file) */
      FOLDER = "folder",

      // Search specific flags
      REGEX = "regex",
      WORD = "word",
      CASE = "case",
    }

    const flagHiddenSchema = zod
      .literal(Flag.HIDDEN)
      .describe(
        "Task is hidden when from pick list, i.e. can be run only directly",
      );

    const flagBuildSchema = zod.literal(Flag.BUILD).describe(dedent`
      Build task.

      Build tasks are also always folder tasks.
    `);

    const flagFolderSchema = zod
      .literal(Flag.FOLDER)
      .describe(
        "Task applies to any workspace folder (i.e. not current dir/file)",
      );

    const flagNotifyOnFailureSchema = zod
      .literal(Flag.NOTIFY_ON_FAILURE)
      .describe("Notify on failure");
    const flagSchema = zod.union([
      zod.literal(Flag.DEDICATED_PANEL),
      zod.literal(Flag.CLEAR),
      zod.literal(Flag.AUTO_RESTART),
      zod.literal(Flag.REINDEX),
      zod.literal(Flag.BACKGROUND),
      zod.literal(Flag.NEW_WINDOW),
      flagBuildSchema,
      zod.literal(Flag.MULTI).describe(dedent`
        Multi-folder task.

        Running such task will run the task in all folders where it's
        applicable.
      `),
      flagNotifyOnFailureSchema,
      flagHiddenSchema,
      flagFolderSchema,
      zod.literal(Flag.REGEX),
      zod.literal(Flag.WORD),
      zod.literal(Flag.CASE),
    ]);

    export enum TaskType {
      PROCESS = "process",
      TERMINAL = "terminal",
      SEARCH = "search",
    }

    export const typeSchema = zod.nativeEnum(TaskType);

    const baseProcessTaskFlagSchema = zod.union([
      flagBuildSchema,
      flagFolderSchema,
      flagHiddenSchema,
    ]);

    const whenSchema = zod.object({
      fileExists: zod
        .string()
        .optional()
        .describe("File exists of given glob pattern"),
      fileMatches: zod
        .string()
        .optional()
        .describe("Current file matches glob pattern"),
      fileExistsInParent: zod
        .string()
        .optional()
        .describe(
          "File exists in current or parent directories and matches given glob pattern",
        ),
    });

    const baseTaskParamsSchema = zod.object({
      title: zod.string().optional(),
      type: typeSchema,
      when: whenSchema.optional(),
      flags: zod.array(flagSchema).optional(),
      folders: zod
        .array(zod.string())
        .default([])
        .optional()
        .describe("Workspace folders in which this task is valid"),
    });

    export type BaseTaskParams = zod.infer<typeof baseTaskParamsSchema>;

    const baseProcessTaskParamsSchema = baseTaskParamsSchema.extend({
      command: zod.string(),
      cwd: zod.string().optional(),
      exitCodes: zod
        .array(zod.number())
        .default([])
        .optional()
        .describe("Expected process exit codes"),
    });

    export type BaseProcessTaskParams = zod.infer<
      typeof baseProcessTaskParamsSchema
    >;

    // only to add auto-complete suggestions to schema
    const knownProblemMatcherSchema = zod.enum([
      "gcc-relative",
      "gcc-absolute",
    ]);

    const terminalTaskParamsSchema = baseProcessTaskParamsSchema.extend({
      type: zod.literal(TaskType.TERMINAL),
      reveal: revealSchema
        .default(Reveal.YES)
        .optional()
        .describe("Reveal terminal when running"),
      onSuccess: endActionSchema.default(EndAction.AUTO).optional(),
      onFailure: endActionSchema.default(EndAction.AUTO).optional(),
      problemMatchers: zod
        .union([
          zod.string(),
          knownProblemMatcherSchema,
          zod.array(zod.union([zod.string(), knownProblemMatcherSchema])),
        ])
        .default([])
        .optional(),
      flags: zod
        .array(
          zod.union([
            ...baseProcessTaskFlagSchema.options,
            zod.literal(Flag.CLEAR),
            zod.literal(Flag.DEDICATED_PANEL),
            zod.literal(Flag.REINDEX),
            zod.literal(Flag.AUTO_RESTART),
            zod.literal(Flag.BACKGROUND),
            zod.literal(Flag.NEW_WINDOW),
            flagNotifyOnFailureSchema,
          ]),
        )
        .optional(),
    });

    export type TerminalTaskParams = zod.infer<typeof terminalTaskParamsSchema>;

    export enum LocationFormat {
      VIMGREP = "vimgrep",
      GTAGS = "gtags",
    }

    const locationFormatSchema = zod.nativeEnum(LocationFormat);

    const ParseOutputSchema = zod.object({
      format: locationFormatSchema,
      tag: zod.string().optional(),
    });

    const processTaskParamsSchema = baseProcessTaskParamsSchema.extend({
      type: zod.literal(TaskType.PROCESS),
      parseOutput: ParseOutputSchema.optional().describe(
        "Extract locations from output using predefined format or custom regular expression",
      ),
      flags: zod.array(baseProcessTaskFlagSchema).optional(),
    });

    export type ProcessTaskParams = zod.infer<typeof processTaskParamsSchema>;

    const searchTaskParamsSchema = baseTaskParamsSchema.extend({
      type: zod.literal(TaskType.SEARCH),
      query: zod.string(),
      searchTitle: zod.string().optional(),
      flags: zod
        .array(
          zod.union([
            flagHiddenSchema,
            zod.literal(Flag.REGEX),
            zod.literal(Flag.WORD),
            zod.literal(Flag.CASE),
          ]),
        )
        .optional(),
    });

    export type SearchTaskParams = zod.infer<typeof searchTaskParamsSchema>;

    const paramsSchema = zod.union([
      terminalTaskParamsSchema,
      processTaskParamsSchema,
      searchTaskParamsSchema,
    ]);

    export type Params = zod.infer<typeof paramsSchema>;

    export const confParamsSetSchema = zod.record(
      zod.string(),
      zod.union([zod.string(), paramsSchema]),
    );

    export type ConfParamsSet = zod.infer<typeof confParamsSetSchema>;
  }
}

export const CONFIG_PREFIX = "qcfg";

const spec = {
  general: Config.section({
    title: "vscode-qcfg",
    isGeneral: true,
    properties: {
      openPathExternal: openPathExternalConfigProperty,
      openUriExternal: openUriExternalConfigProperty,
      autoMarkdownPreview: Config.property({
        schema: zod.boolean(),
        description:
          "Open preview automatically when opening markdown documents.",
      }),
      configRules: Config.property({
        schema: zod.array(Configuration.ConfigRules.ruleSchema).default([]),
        description: "Array of configuration rules per file type, name etc.",
      }),
      tasks: Config.property({
        schema: Configuration.Tasks.confParamsSetSchema.default({}),
        description: "Dictionary of tasks",
        scope: "resource",
      }),
    },
  }),
  autoResize: Config.section({
    title: "Auto Resize",
    properties: {
      steps: Config.property({
        schema: zod.number().default(1),
        description: "Number of steps by which to auto-resize active editor",
      }),
      enabled: Config.property({
        schema: Config.boolean(false),
        description: "Whether auto-resize enabled",
      }),
    },
  }),
  alternate: Config.section({
    title: "Alternate",
    properties: {
      mapping: Config.property({
        schema: zod.record(zod.string(), zod.array(zod.string())).default({}),
        description: "Mapping for alternate (header/source) switch.",
      }),
    },
  }),
  autoSync: Config.section({
    title: "Auto Sync",
    properties: {
      enabled: Config.property({
        schema: Config.boolean(false),
        description: "AutoSync enabled on start",
      }),
      command: Config.property({
        schema: zod.string(),
        description: "AutoSync command.",
      }),
    },
  }),
  newNote: Config.section({
    title: "New Note",
    properties: {
      folder: Config.property({
        schema: zod.string(),
        description: "Workspace folder name for creating new notes.",
      }),
      path: Config.property({
        schema: zod.string(),
        description:
          "Path of notes directory relative to workspace folder root",
      }),
    },
  }),
  git: Config.section({
    title: "Git",
    properties: {
      web: Config.property({
        schema: zod.array(Configuration.Git.entrySchema).default([]),
        description: "List of rules to open current line in Git Web UI.",
      }),
    },
  }),
  remote: Config.section({
    title: "Remote",
    properties: {
      setDefault: Config.property({
        schema: Config.boolean(false),
        description:
          "Per-workspace/folder setting to set it as default remote server",
      }),
    },
  }),
  gtags: Config.section({
    title: "Gtags",
    properties: {
      enabled: Config.property({
        schema: Config.boolean(false),
        description: "Enable Gtags features",
      }),
      workspaceSymbols: Config.property({
        schema: Config.boolean(false),
        description: "Use gtags as workspace symbols provider",
      }),
      hover: Config.property({
        schema: Config.boolean(false),
        description: "Use gtags hover symbol provider",
      }),
    },
  }),
  ctags: Config.section({
    title: "Ctags",
    properties: {
      enabled: Config.property({
        schema: Config.boolean(false),
        description: "Enable Ctags features",
      }),
    },
  }),
  configDir: Config.section({
    title: "Config Directory",
    properties: {
      global: Config.property({
        schema: Config.string("~"),
        description:
          "Global configuration directory for vscode-qcfg specific features (defaults to HOME directory)",
      }),
      workspace: Config.property({
        schema: Config.string("."),
        description:
          "Workspace configuration direcotry for vsdode-qcfg specific features,relative to workspace file's directory or the only folder by default",
      }),
    },
  }),
  fileDiagnostics: Config.section({
    title: "File Diagnostics",
    properties: {
      show: Config.property({
        schema: Config.boolean(true),
        description: "Whether do show per-file diagnostic counts in statusbar",
      }),
      excludeMessage: Config.property({
        schema: zod.string(),
        description: "Exclude diagnostics whose message matches this pattern",
      }),
      excludeSource: Config.property({
        schema: zod.string(),
        description: "Exclude diagnostics whose source matches this pattern",
      }),
      excludeCodes: Config.property({
        schema: zod.array(zod.union([zod.number(), zod.string()])),
        description: "Exclude diagnostics whose code matches any of these",
      }),
    },
  }),
  langClient: Config.section({
    title: "Language Client",
    properties: {
      remote: Config.property({
        schema: Config.boolean(false),
        description: "C/C++ language clients are remote (over SSH)",
      }),
    },
  }),
  clangd: Config.section({
    title: "Clangd",
    properties: {
      restartCommand: Config.property({
        schema: zod.array(zod.string()),
        description: "Custom command for restarting clangd (e.g. kill server)",
      }),
      typeHierarchy: Config.property({
        schema: Config.boolean(true),
        description: "Add clangd provider for type hierarchy",
      }),
      clearCacheCommand: Config.property({
        schema: zod.array(zod.string()),
        description: "Command to clear clangd cache",
      }),
    },
  }),
  ccls: Config.section({
    title: "CCLS",
    properties: {
      clearCacheCommand: Config.property({
        schema: zod.array(zod.string()),
        description: "Command to clear ccls cache",
      }),
      typeHierarchy: Config.property({
        schema: Config.boolean(true),
        description: "Add ccls provider for type hierarchy",
      }),
      callHierarchy: Config.property({
        schema: Config.boolean(true),
        description: "Add ccls provider for call hierarchy",
      }),
    },
  }),
  todo: Config.section({
    title: "TODO",
    properties: {
      keywords: Config.property({
        schema: zod.array(zod.string()).default([]),
        description: "List of TODO keywords",
      }),
    },
  }),
  just: Config.section({
    title: "Just",
    properties: {
      enable: Config.property({
        schema: Config.boolean(true),
        description: "Enable Just task provider",
      }),
      command: Config.property({
        schema: zod
          .union([zod.string(), zod.array(zod.string())])
          .default("just"),
        description:
          "Command to run just.\n\nCan be either excutable or array of executable and arguments.",
      }),
      runWithNpx: Config.property({
        schema: Config.boolean(false),
        description: "Run Just commands inside npx environment",
      }),
      cache: Config.property({
        schema: Config.boolean(false),
        description: "Cache scanned tasks until any Just file changes",
      }),
    },
  }),
  mise: Config.section({
    title: "Mise",
    properties: {
      command: Config.property({
        schema: zod
          .union([zod.string(), zod.array(zod.string())])
          .default("mise"),
        description:
          "Command to run mise.\n\nCan be either excutable or array of executable and arguments.",
      }),
      cache: Config.property({
        schema: Config.boolean(false),
        description: "Cache scanned tasks until any Just file changes",
      }),
    },
  }),
  copyFileLocation: Config.section({
    title: "Copy File Location",
    properties: {
      relativePathBase: Config.property({
        schema: zod
          .enum(["workspaceFolder", "firstWorkspaceFolder"])
          .default("firstWorkspaceFolder"),
        description: "Folder that a copied relative path starts from.",
        enumDescriptions: [
          "Workspace folder of the file, with the folder name prepended in a multi-root workspace",
          "First workspace folder. " +
            "Use it to copy locations for an AI agent, which resolves paths " +
            "relative to its workspace root, usually the first workspace folder.",
        ],
      }),
      prependFirstFolderName: Config.property({
        schema: Config.boolean(true),
        description:
          "When relative paths start from the workspace folder of the file " +
          "in a multi-root workspace, " +
          "prepend the folder name for the first workspace folder too.",
      }),
      alwaysRelative: Config.property({
        schema: Config.boolean(false),
        description:
          "When relative paths start from the first workspace folder, " +
          "copy a file outside of it with a path relative to it. " +
          "When off, such a file is copied with its absolute path.",
      }),
      tildify: Config.property({
        schema: Config.boolean(false),
        description:
          "Replace the home directory with ~ in a copied absolute path.",
      }),
      prefix: Config.property({
        schema: Config.string(""),
        description: "String prepended to every copied path.",
      }),
      prependDotSlash: Config.property({
        schema: Config.boolean(false),
        description:
          "Prepend ./ to a relative path that starts with neither .. " +
          "nor a workspace folder name.",
      }),
      copySelectedIdentifier: Config.property({
        schema: Config.boolean(true),
        description:
          "Copy a selection that covers part of a single line " +
          "as an identifier in backticks, " +
          "followed by the file location in parentheses. " +
          "Applies only to commands run from a keybinding " +
          "or the Command Palette.",
      }),
    },
  }),
  treeSitter: Config.section({
    title: "Tree-sitter",
    properties: {
      languages: Config.property({
        schema: zod.record(zod.string(), zod.string()).default({
          c: "c",
          cpp: "cpp",
          csharp: "csharp",
          css: "css",
          diff: "diff",
          go: "go",
          ini: "ini",
          java: "java",
          javascript: "javascript",
          javascriptreact: "javascript",
          json: "json",
          jsonc: "json",
          lua: "lua",
          makefile: "make",
          markdown: "markdown",
          powershell: "powershell",
          python: "python",
          regex: "regex",
          rust: "rust",
          shellscript: "bash",
          ssh_config: "ssh_config",
          typescript: "typescript",
          typescriptreact: "tsx",
          vim: "vim",
          yaml: "yaml",
        }),
        description:
          "Tree-sitter language for each VSCode language ID " +
          "whose documents have syntax trees, " +
          "as named in the tree-sitter language pack. " +
          "An entry in the settings adds a language ID " +
          "or replaces its language.",
      }),
      maxIncrementalChanges: Config.property({
        schema: zod.number().int().positive().default(50),
        description:
          "Number of changes to a document since its last parse " +
          "above which the next parse starts from scratch " +
          "rather than from the previous syntax tree.",
      }),
      parseTimeoutMillis: Config.property({
        schema: zod.number().int().positive().default(5000),
        description:
          "Time in milliseconds after which parsing a document fails.",
      }),
      updateDelayMillis: Config.property({
        schema: zod.number().int().nonnegative().default(1000),
        description:
          "Time in milliseconds after which the syntax tree " +
          "of the active editor's document is updated, " +
          "counted from the last change of the document " +
          "or from the editor becoming active.",
      }),
    },
  }),
};

export type ConfigSpec = typeof spec;

export const configuration = Config.createObject(CONFIG_PREFIX, spec);

export function generateConfigurationManifest() {
  return Config.generateManifest(CONFIG_PREFIX, spec, packageJson.displayName);
}
