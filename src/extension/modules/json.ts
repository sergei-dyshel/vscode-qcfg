import * as jsoncParser from "jsonc-parser";
import type { Uri } from "vscode";
import { Selection, window } from "vscode";
import { documentText } from "./documentUtils";

/**
 * Open JSON file and select node corresponding to given path.
 */
export async function editJsonPath(uri: Uri, path: jsoncParser.JSONPath) {
  const editor = await window.showTextDocument(uri);
  const document = editor.document;
  const text = documentText(document);
  const tree = jsoncParser.parseTree(text, undefined /* errors */, {
    allowTrailingComma: true,
  });
  const node = jsoncParser.findNodeAtLocation(tree, path);
  if (!node) {
    const pathStr = path.join("/");
    throw new Error(`Could not find ${pathStr} in ${uri}`);
  }
  const anchor = document.positionAt(node.offset);
  editor.selection = new Selection(anchor, anchor);
  editor.revealRange(editor.selection);
}
