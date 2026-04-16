/* eslint-disable unicorn/filename-case */
/* eslint-disable class-methods-use-this */
import { LogLevel, registerLogHandler } from "../library/logging";
import { StreamHandler } from "../library/loggingHandlers";
import * as nodejs from "../library/nodejs";
import { IdentifiedClient } from "../library/remoteClient";
import { MultiClient } from "../library/remoteClient";
import { parseNumber } from "@sergei-dyshel/typescript/string";
import { optique as opt } from "@sergei-dyshel/node";
import { ElementType } from "@sergei-dyshel/typescript/types";
import { mapAsync } from "@sergei-dyshel/typescript/array";
import { basename } from "node:path";
import { assert } from "@sergei-dyshel/typescript/error";

const globalOptions = opt.object({
  verbose: opt.withDefault(
    opt.option("-v", "--verbose", opt.integer({ metavar: "LEVEL" }), {
      description: opt.message`Log verbosity level`,
    }),
    0,
  ),
});

const allOption = opt.object({
  type: opt.constant("all"),
  all: opt.flag("-a", "--all", {
    description: opt.message`Run on all servers`,
  }),
});

const portOption = opt.object({
  type: opt.constant("port"),
  port: opt.option("-P", "--port", opt.integer({ metavar: "PORT" }), {
    description: opt.message`Connect to server on specific port`,
  }),
});

const pathOption = opt.object({
  type: opt.constant("path"),
  path: opt.option("-p", "--path", opt.string({ metavar: "PATH" }), {
    description: opt.message`Choose server with workspace folder matching provided path`,
  }),
});

const noInstanceOption = opt.object({
  type: opt.constant(undefined),
});

const specificOrAllInstance = opt.merge(
  opt.or(allOption, portOption, pathOption, noInstanceOption),
  opt.object({ fallback: opt.constant(false) }),
);

const specificInstanceWithFallback = opt.merge(
  opt.or(portOption, pathOption, noInstanceOption),
  opt.object({
    fallback: opt.optional(
      opt.flag("-f", "--fallback", {
        description: opt.message`Fallback to default or any instance`,
      }),
    ),
  }),
);

const identifyCommand = opt.command(
  "identify",
  opt.object({
    action: opt.constant("identify"),
    instance: specificOrAllInstance,
  }),
  {
    brief: opt.message`Identify servers`,
    description: opt.message`Query all servers and return basic information on each one`,
  },
);

const reloadCommand = opt.command(
  "reload",
  opt.object({
    action: opt.constant("reload"),
    instance: specificOrAllInstance,
  }),
  {
    brief: opt.message`Reload window`,
    description: opt.message`Runs workbench.action.reloadWindow command with delay of 1 second`,
  },
);

const commandCommand = opt.command(
  "command",
  opt.object({
    action: opt.constant("command"),
    instance: specificOrAllInstance,
    name: opt.argument(opt.string({ metavar: "COMMAND_ID" }), {
      description: opt.message`Command name`,
    }),
  }),
  {
    brief: opt.message`Run arbitrary vscode command`,
    description: opt.message`Excecute command by ID`,
  },
);

const openFileCommand = opt.command(
  "open",
  opt.object({
    action: opt.constant("openFile"),
    instance: specificInstanceWithFallback,
    file: opt.argument(opt.string({ metavar: "FILE_NAME" }), {
      description: opt.message`File path, absolute or relative to --folder, may be in format of location FILE_NAME:LINE[:COL]`,
    }),
    line: opt.optional(
      opt.option("-l", "--line", opt.integer({ metavar: "LINE" }), {
        description: opt.message`Line number`,
      }),
    ),
    column: opt.optional(
      opt.option("-c", "--column", opt.integer({ metavar: "COLUMN" }), {
        description: opt.message`Column number`,
      }),
    ),
  }),
  {
    brief: opt.message`Open file`,
    description: opt.message`Open file in given instance`,
  },
);

const openFolderCommand = opt.command(
  "open-folder",
  opt.object({
    action: opt.constant("openFolder"),
    instance: specificInstanceWithFallback,
    folder: opt.argument(opt.string({ metavar: "PATH" }), {
      description: opt.message`Folder of workspace path`,
    }),
  }),
  {
    brief: opt.message`Open folder or workspace`,
    description: opt.message`Open folder or workspace`,
  },
);

const openSshCommand = opt.command(
  "open-ssh",
  opt.object({
    action: opt.constant("openSsh"),
    instance: specificInstanceWithFallback,
    file: opt.argument(opt.string({ metavar: "FILE_NAME" }), {
      description: opt.message`File path in format HOST:PATH`,
    }),
  }),
  {
    brief: opt.message`Open file via SSH`,
    description: opt.message`Open file via SSH in given instance`,
  },
);

const allCommands = [
  identifyCommand,
  reloadCommand,
  commandCommand,
  openFileCommand,
  openFolderCommand,
  openSshCommand,
] as const;

const cliParser = opt.merge(
  globalOptions,
  opt.object("Commands", {
    command: opt.or(...allCommands),
  }),
);

class CliApp {
  constructor(readonly args: opt.InferValue<typeof cliParser>) {}

  async getClient(
    instance: opt.InferValue<typeof specificOrAllInstance>,
    file?: undefined,
  ): Promise<IdentifiedClient | MultiClient>;
  async getClient(
    instance: opt.InferValue<typeof specificInstanceWithFallback>,
    file?: string,
  ): Promise<IdentifiedClient>;
  async getClient(
    instance: opt.InferValue<ElementType<typeof allCommands>>["instance"],
    file?: string,
  ): Promise<IdentifiedClient | MultiClient> {
    if (instance.type === "port") {
      return await IdentifiedClient.connect(instance.port);
    }
    const multiClient = await MultiClient.connect();
    switch (instance.type) {
      case "all":
        return multiClient;
      case "path":
        return multiClient.findByPath(instance.path, instance.fallback);
      case undefined:
        return multiClient.findByPath(file ?? ".", instance.fallback);
    }
  }

  setup() {
    const handler = new StreamHandler("stderr", process.stderr);
    handler.level = LogLevel.WARNING - this.args.verbose;
    handler.formatOptions = { preset: "short" };
    registerLogHandler(handler);
  }

  async run() {
    switch (this.args.command.action) {
      case "identify":
        return this.identify(this.args.command);
      case "reload":
        return this.reload(this.args.command);
      case "command":
        return this.command(this.args.command);
      case "openFile":
        return this.openFile(this.args.command);
      case "openFolder":
        return this.openFolder(this.args.command);
      case "openSsh":
        return this.openSsh(this.args.command);
    }
  }

  async clientRun<T>(
    client: IdentifiedClient | MultiClient,
    fn: (_: IdentifiedClient) => Promise<T>,
  ): Promise<T[] | T> {
    if (client instanceof MultiClient) {
      return mapAsync(client.clients, fn);
    }
    return fn(client);
  }

  async identify(args: opt.InferValue<typeof identifyCommand>) {
    const client = await this.getClient(args.instance);
    console.log(
      await this.clientRun(client, (client) => client.trpc.identify.query()),
    );
  }

  async reload(args: opt.InferValue<typeof reloadCommand>) {
    const client = await this.getClient(args.instance);
    await this.clientRun(client, (client) => client.trpc.reloadWindow.mutate());
  }

  async command(args: opt.InferValue<typeof commandCommand>) {
    const client = await this.getClient(args.instance);
    await this.clientRun(client, (client) =>
      client.trpc.executeCommand.mutate(args.name),
    );
  }

  async openFile(args: opt.InferValue<typeof openFileCommand>) {
    const [path, line = undefined, col = undefined] = args.file.split(":");
    const client = await this.getClient(args.instance, path);
    assert(nodejs.fs.existsSync(path), `File "${path}" does not exist`);
    return client.trpc.openFile.mutate({
      path,
      line: args.line ?? parseNumber(line),
      column: args.column ?? parseNumber(col),
    });
  }

  async openFolder(args: opt.InferValue<typeof openFolderCommand>) {
    const client = await this.getClient(args.instance);
    return client.trpc.openFolder.mutate(args.folder);
  }

  async openSsh(args: opt.InferValue<typeof openSshCommand>) {
    const client = await this.getClient(args.instance);
    return client.trpc.openSsh.mutate(args.file);
  }
}

async function main() {
  const config = opt.run(
    {
      parser: cliParser,
      metadata: {
        name: basename(process.argv[1]),
        version: "1.0.0",
        brief: opt.message`A modern build tool for JavaScript projects`,
      },
    },
    {
      help: { mode: "both", group: "Commands" }, // Both --help and help command
      version: "1.0.0", // Enable version display
      completion: { mode: "command", group: "Commands" },
      aboveError: "usage", // Show usage on errors
      // colors are not good with my themes
      colors: false, // Colored output
    },
  );

  const cli = new CliApp(config);
  cli.setup();
  await cli.run();
}

await main();
