// @ts-check

import eslintConfigPrettier from "eslint-config-prettier";
import eslintPluginUnicorn from "eslint-plugin-unicorn";
import { defineConfig } from "eslint/config";

import myconfig from "@sergei-dyshel/eslint-config";

const off = "off";
const warn = "warn";

export default defineConfig({
  extends: [
    myconfig,
    eslintPluginUnicorn.configs.recommended,
    // must include prettier again because it disables conflicting rules from other plugins
    eslintConfigPrettier,
  ],
  plugins: {
    unicorn: eslintPluginUnicorn,
  },
  rules: {
    // ──────────────────────────────────────────────────────────
    // ESLint core rules
    // ──────────────────────────────────────────────────────────

    "class-methods-use-this": [warn, { enforceForClassFields: false }],

    // ──────────────────────────────────────────────────────────
    // @typescript-eslint
    // ──────────────────────────────────────────────────────────

    // TODO: consider removing this rule, like inherited config does
    "@typescript-eslint/array-type": [warn, { default: "array-simple" }],
    // TODO: consider removing this rule, like inherited config does
    "@typescript-eslint/no-explicit-any": [warn, { ignoreRestArgs: true }],
    // no-explicit-any is enough
    // TODO: consider adding these to main config
    "@typescript-eslint/no-unsafe-member-access": off,
    "@typescript-eslint/no-unsafe-return": off,
    // TODO: consider fixing and removing
    "@typescript-eslint/restrict-template-expressions": off,

    // ──────────────────────────────────────────────────────────
    // sonarjs
    // ──────────────────────────────────────────────────────────

    "sonarjs/cognitive-complexity": off,
    // sometimes assigning to variable and returning it is convenient for debugging
    "sonarjs/prefer-immediate-return": off,

    // ──────────────────────────────────────────────────────────
    // unicorn
    // ──────────────────────────────────────────────────────────

    "unicorn/catch-error-name": [
      warn,
      {
        name: "err",
      },
    ],
    "unicorn/consistent-boolean-name": off,
    "unicorn/consistent-class-member-order": off,
    // REFACTOR: rename all files to kebab-case and reenable this rule
    "unicorn/filename-case": [
      off,
      {
        case: "camelCase",
      },
    ],
    "unicorn/import-style": [
      warn,
      {
        styles: {
          // the rule strips the `node:` prefix before looking up a module
          path: { named: true, namespace: true },
        },
      },
    ],
    "unicorn/max-nested-calls": off,
    // too aggressive
    "unicorn/name-replacements": off,
    "unicorn/no-array-callback-reference": off,
    // will refactor this one day
    "unicorn/no-array-reduce": off,
    "unicorn/no-asterisk-prefix-in-documentation-comments": off,
    "unicorn/no-await-expression-member": off,
    // we do use `null` with meaning different from `undefined`
    "unicorn/no-immediate-mutation": off,
    "unicorn/no-null": off,
    "unicorn/no-top-level-assignment-in-function": off,
    // flags `workspace.workspaceFolders ?? []` in loop headers
    "unicorn/no-unreadable-for-of-expression": off,
    // triggers on `return undefined;`
    "unicorn/no-useless-undefined": off,
    // do not enforce having group seprators
    // (grepping for number will not work as expected)
    "unicorn/numeric-separators-style": [
      warn,
      { onlyIfContainsSeparator: true },
    ],
    // allow importing symbol, using it and reexporting it
    "unicorn/prefer-export-from": [warn, { checkUsedVariables: false }],
    // rule doesn't take vscode EventEmitter into accout
    "unicorn/prefer-event-target": off,
    // still using CommonJS for modules
    "unicorn/prefer-module": off,
    // sometimes using \\ is shorter
    "unicorn/prefer-string-raw": off,
    // TODO: consider re-enabling, it reports many more cases since unicorn 81
    "unicorn/prefer-ternary": off,
    "unicorn/single-line-block-comment-style": off,
    "unicorn/switch-case-braces": off,
  },
});
