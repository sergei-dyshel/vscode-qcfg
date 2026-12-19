import { TempDirectory } from "@sergei-dyshel/node";
import { assert } from "@sergei-dyshel/typescript/error";
import { reportErrorsAndRethrow } from "@sergei-dyshel/vscode/error-handling";
import { tmpdir } from "node:os";
import type {
  ExtensionContext,
  FileChangeEvent,
  FileStat,
  FileSystemProvider,
} from "vscode";
import {
  Disposable,
  EventEmitter,
  FileType,
  Uri,
  window,
  workspace,
} from "vscode";
import { Modules } from "@sergei-dyshel/vscode";
import { runSubprocessAndWait } from "./subprocess";

const SCHEME = "qsshfs";

// an explicit base keeps TempDirectory from reading the CLI config, which has no provider here
const TEMP_DIRECTORY_OPTIONS = { base: tmpdir() };

/** Name of the local copy of a remote file inside its temporary directory. */
const TEMP_FILE_NAME = "file";

export async function openRemoteFileViaSsh(hostPath: string) {
  /**
   * BUG: A path that contains a colon loses the part after it. Split at the
   * first colon only, e.g. with `indexOf`.
   */
  const [host, path] = hostPath.split(":", 2);
  const uri = encodeUri(host, path);
  await window.showTextDocument(uri);
}

const onDidChangeFileEmitter = new EventEmitter<FileChangeEvent[]>();

class WatchedFile {
  stat?: FileStat;

  constructor(public uri: Uri) {}
}

const watchedFiles: WatchedFile[] = [];

function encodeUri(host: string, path: string) {
  return Uri.parse("").with({
    scheme: SCHEME,
    authority: host,
    path: "/" + path,
    query: path.startsWith("/") ? undefined : "home",
  });
}

function decodeUri(uri: Uri) {
  assert(uri.scheme === SCHEME);
  const path = uri.query === "home" ? uri.path.slice(1) : uri.path;
  return [uri.authority, path];
}

function uriToArg(uri: Uri) {
  const [host, path] = decodeUri(uri);
  return `${host}:${path}`;
}

const sshFsProvider: FileSystemProvider = {
  onDidChangeFile: onDidChangeFileEmitter.event,

  watch(
    uri: Uri,
    _options: { recursive: boolean; excludes: string[] },
  ): Disposable {
    watchedFiles.push(new WatchedFile(uri));
    return new Disposable(() => {
      throw new Error("unimplemented");
    });
  },

  async stat(uri: Uri): Promise<FileStat> {
    const [host, path] = decodeUri(uri);
    const result = await runSubprocessAndWait([
      "ssh",
      host,
      `/usr/bin/stat  --printf "%F\\n%W\\n%Y\\n%s" ${path}`,
    ]);
    /**
     * BUG: Parsing the output of stat fails in several ways:
     *
     * - The output is split on the two characters `\n`, while stat prints real
     *   newlines, so every attribute ends up in the first element.
     * - The type of a symbolic link is spelled "symbolik link", so it maps to no
     *   type.
     * - The modification time is read from the birth time, `attrs[1]` instead of
     *   `attrs[2]`.
     * - The times and the size are strings cast to numbers, and the times are in
     *   seconds while VSCode expects milliseconds.
     */
    const attrs = result.stdout.split(String.raw`\n`);
    const type: FileType = (
      {
        "regular file": FileType.File,
        directory: FileType.Directory,
        "symbolik link": FileType.SymbolicLink,
      } as Record<string, FileType>
    )[attrs[0]];
    const ctime = attrs[1] === "?" ? 0 : (attrs[1] as unknown as number);
    const mtime = attrs[2] === "?" ? 0 : (attrs[1] as unknown as number);
    const size =
      type === FileType.Directory ? 0 : (attrs[3] as unknown as number);

    return { type, ctime, mtime, size };
  },

  readDirectory(
    _uri: Uri,
  ): Array<[string, FileType]> | Thenable<Array<[string, FileType]>> {
    throw new Error("unimplementd");
  },

  createDirectory(_uri: Uri): void | Thenable<void> {
    throw new Error("unimplemented");
  },

  readFile: reportErrorsAndRethrow(async (uri: Uri): Promise<Uint8Array> => {
    await using tempDir = await TempDirectory.create(TEMP_DIRECTORY_OPTIONS);
    const temp = tempDir.filePath(TEMP_FILE_NAME);
    await runSubprocessAndWait(["scp", uriToArg(uri), temp]);
    return await workspace.fs.readFile(Uri.file(temp));
  }),

  async writeFile(
    uri: Uri,
    content: Uint8Array,
    _options: { create: boolean; overwrite: boolean },
  ): Promise<void> {
    await using tempDir = await TempDirectory.create(TEMP_DIRECTORY_OPTIONS);
    const temp = tempDir.filePath(TEMP_FILE_NAME);
    await workspace.fs.writeFile(Uri.file(temp), content);
    await runSubprocessAndWait(["scp", temp, uriToArg(uri)]);
  },

  delete(_uri: Uri, _options: { recursive: boolean }): void | Thenable<void> {
    throw new Error("unimplemented");
  },

  rename(
    _oldUri: Uri,
    _newUri: Uri,
    _options: { overwrite: boolean },
  ): void | Thenable<void> {
    throw new Error("unimplemented");
  },
};

function activate(context: ExtensionContext) {
  context.subscriptions.push(
    workspace.registerFileSystemProvider(SCHEME, sshFsProvider, {
      isCaseSensitive: true,
      isReadonly: false,
    }),
  );
}

Modules.register(activate);
