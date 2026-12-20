import { ModuleLogger } from "@sergei-dyshel/node/logging";
import { isSubPath } from "@sergei-dyshel/node/path";
import { arrayUniq } from "@sergei-dyshel/typescript/array";
import { assert, assertNotNull } from "@sergei-dyshel/typescript/error";
import {
  expandTemplate,
  splitWithRemainder,
} from "@sergei-dyshel/typescript/string";
import {
  Commands,
  getActiveTextEditor,
  PersistentGenericQuickPick,
} from "@sergei-dyshel/vscode";
import { openUriExternal } from "@sergei-dyshel/vscode/open-external";
import { dirname as dirName, relative } from "node:path";
import type { SimpleGit } from "simple-git";
import { simpleGit } from "simple-git";
import type { TextEditor } from "vscode";
import { Uri, window } from "vscode";
import type { Configuration } from "../../library/configuration";
import { configuration } from "../../library/configuration";
import { baseCommandsMetadata } from "../common";

const logger = new ModuleLogger();

const SHORT_SHA_LEN = 7;

interface RemoteInfo {
  name: string;
  url: string;
}

interface Info {
  hash: string;
  shortHash: string;
  file: string;
  line: number;
  workdir: string;
  branch?: {
    name: string;
    upstream?: {
      name: string;
      remote?: RemoteInfo;
    };
  };
  origin?: RemoteInfo;
}

interface Link extends Configuration.Git.Link {
  tag: string;
}

async function getRemoteInfo(git: SimpleGit, name: string) {
  const config = await git.getConfig(`remote.${name}.url`);
  return { name, url: config.value! };
}

/**
 * Collect the Git {@link Info} for the editor's file at the cursor line.
 */
async function getInfo(editor: TextEditor) {
  const document = editor.document;
  const line = editor.selection.active.line + 1;
  const fileDir = dirName(document.uri.fsPath);
  const git = simpleGit(fileDir);
  const workdir = await git.revparse(["--show-toplevel"]);
  await git.cwd(workdir);
  const hash = await git.revparse("HEAD");

  const file = relative(workdir, document.fileName);

  const info: Info = {
    workdir,
    file,
    line,
    hash,
    shortHash: hash.slice(0, SHORT_SHA_LEN),
  };
  try {
    const branch = await git.revparse(["--abbrev-ref", "HEAD"]);
    if (branch !== "HEAD") {
      info.branch = { name: branch };
      try {
        const upstream = await git.revparse([
          "--abbrev-ref",
          "--symbolic-full-name",
          "@{u}",
        ]);

        const [remoteName, remoteBranch] = splitWithRemainder(
          upstream,
          /\//,
          1,
        );
        info.branch.upstream = {
          name: remoteBranch,
          remote: await getRemoteInfo(git, remoteName),
        };
        // eslint-disable-next-line no-empty
      } catch {}
    }
    // eslint-disable-next-line no-empty
  } catch {}
  try {
    info.origin = await getRemoteInfo(git, "origin");
    // eslint-disable-next-line no-empty
  } catch {}
  return info;
}

@Commands.Global({ ...baseCommandsMetadata, nameInfix: "git" })
export class GitCommands {
  @Commands.GlobalCommand({ title: "Git - dump info" })
  static async dump() {
    const editor = getActiveTextEditor();
    const info = await getInfo(editor);
    const infoStr = JSON.stringify(
      info,
      undefined /* replacer */,
      4 /* space */,
    );
    logger.info(infoStr);
    await window.showInformationMessage(infoStr);
  }

  @Commands.GlobalCommand({ title: "Git - Web links" })
  static async weblinks() {
    const config = configuration.git.web.get();
    assert(config.length > 0, "Git web links not configured");

    const editor = getActiveTextEditor();
    const document = editor.document;
    const filename = document.fileName;
    const info = await getInfo(editor);
    const remote = info.branch?.upstream?.remote ?? info.origin;
    assertNotNull(remote, 'No tracking branch and no "origin" remote found');

    assert(
      isSubPath(info.workdir, filename),
      `Expected file ${filename} to be relative to Git working dir ${info.workdir}`,
    );
    const subs = {
      hash: info.hash,
      shortHash: info.shortHash,
      branch: info.branch?.upstream?.name ?? info.branch?.name,
      file: info.file,
      line: String(info.line),
    };
    const remoteUrl = remote.url;
    logger.debug(`Matching remote URL ${remoteUrl} against configuration`);
    const links: Link[] = [];
    for (const cfgEntry of config) {
      try {
        for (const cfgRemote of cfgEntry.remotes) {
          const regexp = new RegExp(cfgRemote);
          if (!regexp.test(remoteUrl)) continue;
          for (const linkCfg of cfgEntry.links) {
            try {
              const title = expandTemplate(
                // eslint-disable-next-line unicorn/no-unsafe-string-replacement -- link templates refer to capture groups, such as $<pkg>
                remoteUrl.replace(regexp, linkCfg.title),
                subs,
                { throwWhenNotExist: true },
              );
              const url = expandTemplate(
                // eslint-disable-next-line unicorn/no-unsafe-string-replacement -- link templates refer to capture groups, such as $<pkg>
                remoteUrl.replace(regexp, linkCfg.url),
                subs,
                { throwWhenNotExist: true },
              );
              const tag = linkCfg.title;
              links.push({ title, url, tag });
            } catch (err: unknown) {
              logger.debug(
                `Error processing config Git web link config entry link ${linkCfg.title}: ${String(err)}`,
              );
            }
          }
          break;
        }
      } catch (err: unknown) {
        logger.debug(
          `Error processing config Git web link config entry: ${String(err)}`,
        );
      }
    }

    assert(links.length > 0, `No Git web links found`);

    const uniqLinks = arrayUniq(links, (x, y) => x.url === y.url);

    const qp = new PersistentGenericQuickPick(
      (link: Link) => ({
        label: link.title,
      }),
      (link) => link.tag,
      "web_links",
      uniqLinks,
    );
    const selectedLink = await qp.select();

    if (!selectedLink) return;
    logger.debug(`Opening Git web link: ${selectedLink.url}`);
    await openUriExternal(Uri.parse(selectedLink.url, true /* strict */), {
      config: configuration.general.openUriExternal,
    });
  }
}
