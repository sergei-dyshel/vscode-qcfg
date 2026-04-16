import { default as zodToJsonSchema } from "zod-to-json-schema";
import { Config } from "../library/config";
import type { ExtensionPackageJson } from "@sergei-dyshel/vscode";

export function generateConfig() {
  const schema = zodToJsonSchema(Config.allSchema, { $refStrategy: "none" });
  // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-explicit-any
  const properties = (schema as any).properties;
  properties["qcfg.tasks"].scope = "resource";

  const pkg: ExtensionPackageJson.Manifest = {
    contributes: {
      configuration: {
        title: "Qcfg configuration",
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        properties,
      },
    },
  };

  return pkg;
}
