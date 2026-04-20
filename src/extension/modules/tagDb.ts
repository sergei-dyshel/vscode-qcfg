import { Commands } from "@sergei-dyshel/vscode";
import type { ExtensionContext } from "vscode";
import { workspace } from "vscode";
import { baseCommandsMetadata } from "../common";
import { Modules } from "./module";

async function createDb() {
  return workspace.findFiles("**");
}

@Commands.Global({
  ...baseCommandsMetadata,
  nameInfix: "tagdb",
  commandPalette: false,
})
// eslint-disable-next-line @typescript-eslint/no-extraneous-class
export class TagDbCommands {
  @Commands.GlobalCommand({ title: "Create tag database" })
  static async create() {
    return createDb();
  }
}

// eslint-disable-next-line @typescript-eslint/no-empty-function
function activate(_context: ExtensionContext) {}

Modules.register(activate);
