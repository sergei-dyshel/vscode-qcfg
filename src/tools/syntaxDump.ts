import type {
  CommandLineChoiceParameter,
  CommandLineIntegerParameter,
  CommandLineStringParameter,
  ICommandLineActionOptions,
} from "@rushstack/ts-command-line";
import {
  CommandLineAction,
  CommandLineParser,
} from "@rushstack/ts-command-line";
import { readFileSync } from "node:fs";
import { extname } from "node:path";
import { LogLevel, registerLogHandler } from "../library/logging";
import { StreamHandler } from "../library/loggingHandlers";
import type { SyntaxTree } from "../library/treeSitter";
import { nodeToObject, TreeSitter } from "../library/treeSitter";

const KNOWN_EXTENSIONS: Record<string, string[]> = {
  go: [".go"],
};

abstract class CliAction extends CommandLineAction {
  constructor(
    protected cli: Cli,
    options: ICommandLineActionOptions,
  ) {
    super(options);
  }
}

class TreeAction extends CliAction {
  constructor(cli: Cli) {
    super(cli, {
      actionName: "tree",
      summary: "Dump syntax tree",
      documentation: "Parse file syntax tree and dump it in JSON format",
    });
  }

  // eslint-disable-next-line @typescript-eslint/no-empty-function,class-methods-use-this
  override onDefineParameters() {}

  // eslint-disable-next-line @typescript-eslint/require-await
  async onExecute() {
    console.log(`Parsing ${this.cli.filename}`);
    console.log(
      JSON.stringify(nodeToObject(this.cli.tree.rootNode), undefined, 2),
    );
  }
}

class Cli extends CommandLineParser {
  language!: string;
  filename!: string;

  private verbose!: CommandLineIntegerParameter;
  private languageParam!: CommandLineChoiceParameter;
  private filenameParam!: CommandLineStringParameter;

  tree!: SyntaxTree;

  constructor() {
    super({
      toolFilename: "syntaxDump",
      toolDescription: "Dump file syntax tree in various formats",
    });
    this.addAction(new TreeAction(this));
  }

  protected override onDefineParameters() {
    this.languageParam = this.defineChoiceParameter({
      parameterLongName: "--language",
      parameterShortName: "-l",
      description: "Language of provided source file",
      alternatives: [...TreeSitter.supportedLanguages()],
    });

    this.filenameParam = this.defineStringParameter({
      parameterLongName: "--filename",
      parameterShortName: "-f",
      description: "File name to parse",
      argumentName: "FILENAME",
      required: true,
    });
    this.verbose = this.defineIntegerParameter({
      parameterLongName: "--verbose",
      parameterShortName: "-v",
      argumentName: "LEVEL",
      description: "Log verbosity level",
      defaultValue: 0,
    });
  }

  protected override async onExecute() {
    const handler = new StreamHandler("stderr", process.stderr);
    handler.level = LogLevel.WARNING - this.verbose.value!;
    handler.formatOptions = { preset: "short" };
    registerLogHandler(handler);

    this.filename = this.filenameParam.value!;
    this.language = this.languageParam.value ?? detectLanguage(this.filename);
    this.tree = TreeSitter.language(this.language).parse(
      readFileSync(this.filename).toString(),
    ) as SyntaxTree;
    return super.onExecute();
  }
}

function detectLanguage(filename: string): string {
  const ext = extname(filename);
  for (const language in KNOWN_EXTENSIONS) {
    if (KNOWN_EXTENSIONS[language].includes(ext)) {
      return language;
    }
  }
  throw new Error(`Couldn't auto-detect language of ${filename}`);
}

async function main() {
  await new Cli().executeWithoutErrorHandling();
}

// eslint-disable-next-line @typescript-eslint/no-floating-promises, unicorn/prefer-top-level-await
main().then(() => {});
