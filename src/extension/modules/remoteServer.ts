import { createHTTPServer, initTRPC } from "@sergei-dyshel/node/trpc";
import { str } from "@sergei-dyshel/typescript";
import { zod } from "@sergei-dyshel/typescript/zod";
import {
  Commands,
  ExtensionContext,
  getWindowTitle,
  getWorkspaceRoot,
  positionAsRange,
  rangeAsSelection,
} from "@sergei-dyshel/vscode";
import { openFolder } from "@sergei-dyshel/vscode/builtin-commands";
import {
  reportAsyncErrors,
  reportErrorsAndRethrow,
} from "@sergei-dyshel/vscode/error-handling";
import { commands, Position, Uri, window, workspace } from "vscode";
import { configuration } from "../../library/config";
import { PORT_RANGE } from "../../library/remoteClient";
import { baseCommandsMetadata } from "../common";
import { logger } from "../logging";
import { Modules } from "@sergei-dyshel/vscode";
import { openRemoteFileViaSsh } from "./sshFs";
import { focusWindow } from "./windowState";

export interface IdentifyResult {
  workspaceFile?: string;
  workspaceName?: string;
  workspaceFolders?: string[];
  setDefaultTimestamp: number;
}

const trpc = initTRPC.create();

const middleware = trpc.middleware(async ({ path, input, next }) => {
  logger.debug(str`Received remote request "${path}" with input: ${input}`);
  const result = await next();

  if (result.ok) {
    logger.debug(str`Response "${path}": ${result.data}`);
  } else {
    logger.debug(str`Request "${path}" failed: ${result.error.cause}`);
  }
  return result;
});

const procedure = trpc.procedure.use(middleware);

const remoteRouter = trpc.router({
  // eslint-disable-next-line @typescript-eslint/require-await
  identify: procedure.query(async () => {
    return {
      workspaceFile: getWorkspaceRoot(),
      workspaceName: getWindowTitle(),
      workspaceFolders: workspace.workspaceFolders?.map(
        (folder) => folder.uri.fsPath,
      ),
      setDefaultTimestamp: lastSetDefaultTimestamp,
    } satisfies IdentifyResult;
  }),

  openFile: procedure
    .input(
      zod.object({
        path: zod.string(),
        line: zod.number().optional(),
        column: zod.number().optional(),
      }),
    )
    .mutation(async ({ input }) => {
      const selection =
        input.line === undefined
          ? undefined
          : rangeAsSelection(
              positionAsRange(
                new Position(input.line - 1, (input.column ?? 1) - 1),
              ),
            );
      await focusWindow();
      await window
        .showTextDocument(Uri.file(input.path), { selection })
        .then(() => {});
    }),

  openSsh: procedure.input(zod.string()).mutation(async ({ input: path }) => {
    await focusWindow();
    await openRemoteFileViaSsh(path);
  }),

  executeCommand: procedure
    .input(zod.string())
    .mutation(async ({ input: name }) => {
      return commands.executeCommand(name);
    }),

  openFolder: procedure
    .input(zod.string())
    .mutation(async ({ input: path }) => {
      return openFolder(path, true /* newWindow */).then(() => {});
    }),

  reloadWindow: procedure.mutation(() => {
    setTimeout(() => {
      reportAsyncErrors(
        commands.executeCommand("workbench.action.reloadWindow"),
      );
    }, 1000);
  }),
});

export type RemoteRouter = typeof remoteRouter;

let lastSetDefaultTimestamp = 0;

function setDefaultServer() {
  lastSetDefaultTimestamp = Date.now();
}

function startServer() {
  const server = createHTTPServer({
    router: remoteRouter,
  });
  for (const port of PORT_RANGE) {
    try {
      server.listen(port);
      logger.info(`Remote server started on port ${port}`);
      ExtensionContext.get().subscriptions.push({
        dispose: () => {
          server.close();
        },
      });
      return;
    } catch (err) {
      const error = err as NodeJS.ErrnoException;
      if (error.code === "EADDRINUSE") {
        logger.debug(`Port ${port} already in use`);
      } else {
        logger.error(`Error listening on port ${port}: ${error.message}`);
      }
    }
  }
  throw new Error("Could not start remote server");
}

@Commands.Global({ ...baseCommandsMetadata, nameInfix: "remote" })
export class RemoteServerCommands {
  @Commands.GlobalCommand({ title: "Set as default remote server" })
  static setDefault() {
    setDefaultServer();
  }
}

function activate(context: ExtensionContext.Type) {
  reportErrorsAndRethrow(startServer)();

  context.subscriptions.push(
    configuration.remote.setDefault.onDidChange(
      (value) => {
        if (value) setDefaultServer();
        else lastSetDefaultTimestamp = 0;
      },
      { initial: true },
    ),
  );
}

Modules.register(activate);
