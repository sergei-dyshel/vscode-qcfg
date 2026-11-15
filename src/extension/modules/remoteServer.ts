import { createHTTPServer } from "@sergei-dyshel/node/trpc";
import {
  createRemoteRouter,
  PORT_RANGE,
  type IdentifyResult,
  type RemoteHandler,
} from "@sergei-dyshel/node/vscode-remote";
import { match, P } from "@sergei-dyshel/typescript/pattern";
import {
  BuiltinCommand,
  Commands,
  ExtensionContext,
  getWindowTitle,
  getWorkspaceRoot,
  lineRange,
  Modules,
  positionAsRange,
  rangeAsSelection,
} from "@sergei-dyshel/vscode";
import { reportAsyncErrors } from "@sergei-dyshel/vscode/error-handling";
import { commands, Position, Uri, window, workspace } from "vscode";
import { focusWindow } from "../../interop";
import { configuration } from "../../library/configuration";
import { baseCommandsMetadata } from "../common";
import { logger } from "../logging";
import { openRemoteFileViaSsh } from "./sshFs";

let lastSetDefaultTimestamp = 0;

const remoteHandler: RemoteHandler = {
  identify() {
    return Promise.resolve({
      workspaceFile: getWorkspaceRoot(),
      workspaceName: getWindowTitle(),
      workspaceFolders: workspace.workspaceFolders?.map(
        (folder) => folder.uri.fsPath,
      ),
      setDefaultTimestamp: lastSetDefaultTimestamp,
      focused: window.state.focused,
    } satisfies IdentifyResult);
  },

  async openFile(input) {
    const range = match(input)
      .with({ line: P.number }, (position) =>
        positionAsRange(
          new Position(position.line - 1, (position.column ?? 1) - 1),
        ),
      )
      .with({ startLine: P.number }, (range) =>
        lineRange(range.startLine - 1, range.endLine),
      )
      .otherwise(() => undefined);
    const selection = range === undefined ? undefined : rangeAsSelection(range);
    await focusWindow.run();
    await window
      .showTextDocument(Uri.file(input.path), { selection })
      .then(() => {});
  },

  async openSsh(path) {
    await focusWindow.run();
    await openRemoteFileViaSsh(path);
  },

  executeCommand(name) {
    return Promise.resolve(commands.executeCommand(name));
  },

  async openFolder(path) {
    await BuiltinCommand.openFolder(path, true /* newWindow */);
  },

  reloadWindow() {
    setTimeout(() => {
      reportAsyncErrors(
        commands.executeCommand("workbench.action.reloadWindow"),
      );
    }, 1000);
  },

  async focus() {
    await BuiltinCommand.focusWindow();
  },
};

function setDefaultServer() {
  lastSetDefaultTimestamp = Date.now();
}

async function startServer() {
  const server = createHTTPServer({
    router: createRemoteRouter(remoteHandler),
  });
  for (const port of PORT_RANGE) {
    try {
      // `listen` reports `EADDRINUSE` asynchronously via the `error` event rather than throwing,
      // so bind attempts must be awaited to fall back to the next port.
      await listenOnPort(server, port);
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

/**
 * Bind the server to the port; reject on the first bind error.
 */
function listenOnPort(
  server: ReturnType<typeof createHTTPServer>,
  port: number,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const onError = (err: NodeJS.ErrnoException) => {
      server.removeListener("listening", onListening);
      reject(err);
    };
    const onListening = () => {
      server.removeListener("error", onError);
      resolve();
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port);
  });
}

@Commands.Global({ ...baseCommandsMetadata, nameInfix: "remote" })
export class RemoteServerCommands {
  @Commands.GlobalCommand({ title: "Set as default remote server" })
  static setDefault() {
    setDefaultServer();
  }
}

function activate(context: ExtensionContext.Type) {
  reportAsyncErrors(startServer());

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
