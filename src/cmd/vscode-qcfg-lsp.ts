import {
  configureLogging,
  ConsoleAppender,
  LogLevel,
  RootLogger,
} from "@sergei-dyshel/node/logging";
import type {
  InitializeParams,
  InitializeResult,
} from "vscode-languageserver/node";
import {
  createConnection,
  ProposedFeatures,
  TextDocumentSyncKind,
} from "vscode-languageserver/node";
import { open } from "node:fs/promises";

configureLogging({
  handler: {
    level: LogLevel.DEBUG,
    appenders: [
      new ConsoleAppender({
        filehandle: await open("vscode-qcfg-lsp.log", "a"),
      }),
    ],
  },
});
const logger = RootLogger.get();

logger.info("Starting");
logger.info("env", process.env);

const connection = createConnection(ProposedFeatures.all);

let hasWorkspaceFolderCapability = false;
let hasDiagnosticRelatedInformationCapability = false;

connection.onInitialize((params: InitializeParams) => {
  const capabilities = params.capabilities;
  logger.info("Client capabilities", capabilities);

  hasWorkspaceFolderCapability = !!(
    capabilities.workspace && !!capabilities.workspace.workspaceFolders
  );
  hasDiagnosticRelatedInformationCapability =
    !!capabilities.textDocument?.publishDiagnostics?.relatedInformation;
  console.log(hasDiagnosticRelatedInformationCapability);

  const result: InitializeResult = {
    capabilities: {
      textDocumentSync: TextDocumentSyncKind.None,
      // Tell the client that this server supports code completion.
      completionProvider: {
        resolveProvider: true,
      },
    },
  };
  if (hasWorkspaceFolderCapability) {
    result.capabilities.workspace = {
      workspaceFolders: {
        supported: true,
      },
    };
  }
  return result;
});

connection.onInitialized(() => {
  if (hasWorkspaceFolderCapability) {
    connection.workspace.onDidChangeWorkspaceFolders((_event) => {
      connection.console.log("Workspace folder change event received.");
    });
  }
});

// connection.onDefinition(async (params, CancellationToken) => {
//   params.position;
// });
// Listen on the connection
connection.listen();
