import { Commands } from "@sergei-dyshel/vscode";
import { workspace } from "vscode";
import { baseCommandsMetadata } from "../common";

async function createDb() {
  return workspace.findFiles("**");
}

@Commands.Global({
  ...baseCommandsMetadata,
  nameInfix: "tagdb",
  commandPalette: false,
})
export class TagDbCommands {
  @Commands.GlobalCommand({ title: "Create tag database" })
  static async create() {
    return createDb();
  }
}
