// @ts-check

import eslint from "@eslint/js";
import eslintConfigPrettier from "eslint-config-prettier";
import eslintImportPlugin from "eslint-plugin-import";
import eslintPluginNoRelativeImportPaths from "eslint-plugin-no-relative-import-paths";
import "eslint-plugin-only-warn";
import eslintPluginSonarJs from "eslint-plugin-sonarjs";
import eslintPluginUnicorn from "eslint-plugin-unicorn";
import tseslint from "typescript-eslint";

// "plugin:sonarjs/recommended",
// "plugin:unicorn/recommended",
// "eslint:recommended",
// "plugin:import/recommended",
// "plugin:@typescript-eslint/eslint-recommended",
// "plugin:@typescript-eslint/recommended-requiring-type-checking",
// "plugin:@typescript-eslint/recommended",
// "prettier",

const off = "off";
const never = "never";
const warn = "warn";
const always = "always";

export default tseslint.config(
  eslint.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  // TODO: enable after upgrade
  // eslintPluginSonarJs.configs.recommended,
  // @ts-ignore
  eslintPluginUnicorn.configs["flat/recommended"],
  eslintImportPlugin.flatConfigs.recommended,

  // prettier must be last one because it disables conflicting rules from other plugins
  // @ts-ignore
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
      "@typescript-eslint": tseslint.plugin,
      "no-relative-import-paths": eslintPluginNoRelativeImportPaths,
      "sonarjs": eslintPluginSonarJs,
    },
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        project: true,
      },
    },
    linterOptions: {
      reportUnusedDisableDirectives: warn,
    },
    rules: {
      // ──────────────────────────────────────────────────────────
      // ESLint core rules
      // ──────────────────────────────────────────────────────────

      "arrow-function": off,
      "arrow-parens": off,
      "camelcase": [
        warn,
        {
          allow: ["child_process"],
        },
      ],
      "class-methods-use-this": [warn, { enforceForClassFields: false }],
      "comma-dangle": off,
      "consistent-return": off,
      "curly": off,
      "default-case": off,
      "func-names": [warn, never],
      "function-paren-newline": off,
      "global-require": off,
      "implicit-arrow-linebreak": off,
      "indent": off,
      "max-classes-per-file": off,
      "max-len": off,
      "new-cap": [
        warn,
        {
          newIsCapExceptions: ["default"],
          // Commands decorators
          capIsNewExceptionPattern: "^Commands\\.*",
        },
      ],
      "no-await-in-loop": off,
      "no-bitwise": off,
      "no-confusing-arrow": off,
      "no-console": off,
      "no-constant-condition": [warn, { checkLoops: false }],
      "no-continue": off,
      "no-extend-native": [
        warn,
        { exceptions: ["Array", "Set", "Map", "Promise"] },
      ],
      "no-inner-declarations": off,
      "no-nested-ternary": off,
      "no-param-reassign": off,
      "no-plusplus": [warn, { allowForLoopAfterthoughts: true }],
      "no-restricted-globals": off,
      "no-restricted-syntax": off,
      "no-underscore-dangle": off,
      "no-useless-constructor": off,
      "no-useless-return": off,
      "no-void": [warn, { allowAsStatement: true }],
      "nonblock-statement-body-position": off,
      // conflicts with prettier (bracket-spacing)
      "object-curly-newline": off,
      "object-curly-spacing": off,
      "operator-linebreak": off,
      "prefer-destructuring": off,
      "prefer-template": off,
      "radix": off,
      "semi-spacing": off,
      // 'space-before-function-paren': [warn, { anonymous: ignore, named: never }],
      "space-before-function-paren": off,
      "spaced-comment": [warn, always, { markers: ["/"] }],
      "strict": off,

      // ──────────────────────────────────────────────────────────
      // @typescript-eslint
      // ──────────────────────────────────────────────────────────

      "@typescript-eslint/array-type": [warn, { default: "array-simple" }],
      // see: https://github.com/typescript-eslint/typescript-eslint/issues/2077
      "@typescript-eslint/camelcase": off,
      "@typescript-eslint/explicit-function-return-type": off,
      "@typescript-eslint/explicit-member-accessibility": [
        warn,
        {
          accessibility: "no-public",
        },
      ],
      "@typescript-eslint/explicit-module-boundary-types": off,
      "@typescript-eslint/generic-type-naming": off,
      "@typescript-eslint/init-declarations": off,
      "@typescript-eslint/lines-between-class-members": [
        warn,
        always,
        { exceptAfterSingleLine: true },
      ],
      "@typescript-eslint/member-ordering": off,
      "@typescript-eslint/naming-convention": [
        warn,
        {
          selector: "enumMember",
          format: ["UPPER_CASE"],
        },
      ],
      // allow arrow functions returning void expression
      "@typescript-eslint/no-confusing-void-expression": [
        warn,
        { ignoreArrowShorthand: true },
      ],
      "@typescript-eslint/no-empty-function": [
        warn,
        { allow: ["arrowFunctions", "private-constructors"] },
      ],
      "@typescript-eslint/no-explicit-any": [warn, { ignoreRestArgs: true }],
      "@typescript-eslint/no-extraneous-class": [
        warn,
        {
          allowEmpty: true,
          // "@Commands." decorator is used on class with static commands
          allowWithDecorator: true,
        },
      ],
      "@typescript-eslint/no-magic-numbers": off,
      "@typescript-eslint/no-namespace": off,
      "@typescript-eslint/no-non-null-assertion": off,
      "@typescript-eslint/no-parameter-properties": off,
      "@typescript-eslint/no-require-imports": off,
      "@typescript-eslint/no-type-alias": off,
      // no-explicit-any is enough
      "@typescript-eslint/no-unsafe-call": off,
      "@typescript-eslint/no-unsafe-member-access": off,
      "@typescript-eslint/no-unsafe-return": off,
      "@typescript-eslint/no-untyped-public-signature": off,
      "@typescript-eslint/no-unused-vars": off,
      "@typescript-eslint/no-useless-constructor": "error",
      "@typescript-eslint/no-var-requires": off,
      "@typescript-eslint/object-curly-spacing": [warn, always],
      "@typescript-eslint/parameter-properties": off,
      "@typescript-eslint/prefer-enum-initializers": off,
      "@typescript-eslint/prefer-literal-enum-member": [off],
      "@typescript-eslint/prefer-readonly-parameter-types": off,
      "@typescript-eslint/restrict-template-expressions": off,
      "@typescript-eslint/sort-type-union-intersection-members": off,
      "@typescript-eslint/strict-boolean-expressions": off,
      "@typescript-eslint/typedef": off,
      "@typescript-eslint/unbound-method": [warn, { ignoreStatic: true }],

      // ──────────────────────────────────────────────────────────
      // import
      // ──────────────────────────────────────────────────────────

      // we don't need extensions because of tsconfig's "module: preserve"
      "import/extensions": off,
      "import/no-duplicates": off,
      "import/no-extraneous-dependencies": [warn, { devDependencies: true }],
      "import/no-unresolved": off,
      // disable when using organizeImiports
      // 'import/order': [
      //   warn,
      //   {
      //     alphabetize: { order: 'asc' },
      //     'newlines-between': 'always',
      //   },
      // ],
      "import/order": off,
      "import/prefer-default-export": off,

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

      // ──────────────────────────────────────────────────────────
      // no-relative-import-paths
      // ──────────────────────────────────────────────────────────
    },
  },
);
