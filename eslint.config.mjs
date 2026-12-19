// @ts-check

import myconfig from "@sergei-dyshel/eslint-config";
import { defineConfig } from "eslint/config";

const off = "off";

export default defineConfig({
  extends: [myconfig],
  rules: {
    // REFACTOR: rename all files to kebab-case and reenable this rule
    "unicorn/filename-case": [
      off,
      {
        case: "camelCase",
      },
    ],
  },
});
