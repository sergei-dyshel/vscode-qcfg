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
// eslint-disable-next-line @typescript-eslint/no-extraneous-class
export class TagDbCommands {
  @Commands.GlobalCommand({ title: "Create tag database" })
  static async create() {
    return createDb();
  }
}
