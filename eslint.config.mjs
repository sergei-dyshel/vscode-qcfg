// @ts-check

import eslintConfigPrettier from "eslint-config-prettier";
import eslintPluginSonarJs from "eslint-plugin-sonarjs";
import eslintPluginUnicorn from "eslint-plugin-unicorn";
import tseslint from "typescript-eslint";

import myconfig from "@sergei-dyshel/eslint-config";

// "plugin:sonarjs/recommended",
// "plugin:unicorn/recommended",
// "eslint:recommended",
// "plugin:import/recommended",
// "plugin:@typescript-eslint/eslint-recommended",
// "plugin:@typescript-eslint/recommended-requiring-type-checking",
// "plugin:@typescript-eslint/recommended",
// "prettier",

const off = "off";
const warn = "warn";

export default tseslint.config(
  ...myconfig,

  // TODO: enable after upgrade
  // eslintPluginSonarJs.configs.recommended,
  // @ts-ignore
  eslintPluginUnicorn.configs["flat/recommended"],

  // must include prettier again because it disables conflicting rules from other plugins
  eslintConfigPrettier,
  {
    ignores: [
      "out/",
      "dist/",
      ".ts-node/",
      "eslint.config.mjs",
      "vscode.proposed.*.d.ts",
    ],
  },
  {
    plugins: {
      sonarjs: eslintPluginSonarJs,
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

      // do not require sorted character classes
      "unicorn/better-regex": [warn, { sortCharacterClasses: false }],
      "unicorn/catch-error-name": [
        warn,
        {
          name: "err",
        },
      ],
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
            "node:path": { named: true, namespace: true },
          },
        },
      ],
      "unicorn/no-array-callback-reference": off,
      // will refactor this one day
      "unicorn/no-array-reduce": off,
      "unicorn/no-await-expression-member": off,
      // we do use `null` with meaning different from `undefined`
      "unicorn/no-null": off,
      // triggers on `return undefined;`
      "unicorn/no-useless-undefined": off,
      // do not enforce having group seprators
      // (grepping for number will not work as expected)
      "unicorn/numeric-separators-style": [
        warn,
        { onlyIfContainsSeparator: true },
      ],
      // allow importing symbol, using it and reexporting it
      "unicorn/prefer-export-from": [warn, { ignoreUsedVariables: true }],
      // rule doesn't take vscode EventEmitter into accout
      "unicorn/prefer-event-target": off,
      // still using CommonJS for modules
      "unicorn/prefer-module": off,
      // sometimes using \\ is shorter
      "unicorn/prefer-string-raw": off,
      // too aggressive
      "unicorn/prevent-abbreviations": off,
      "unicorn/switch-case-braces": off,
    },
  },
);
