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
      sonarjs: eslintPluginSonarJs,
    },
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        project: true,
      },
    },
    linterOptions: {
      // TODO: enable this
      // reportUnusedDisableDirectives: warn,
    },
    rules: {
      strict: off,
      curly: off,
      "comma-dangle": off,
      "import/prefer-default-export": off,
      "nonblock-statement-body-position": off,
      "import/no-unresolved": off,
      "import/no-extraneous-dependencies": [warn, { devDependencies: true }],
      // we don't need extensions because of tsconfig's "module: preserve"
      "import/extensions": off,
      "no-restricted-syntax": off,
      "prefer-template": off,
      "arrow-parens": off,
      "max-classes-per-file": off,
      "operator-linebreak": off,
      "no-useless-constructor": off,
      "no-continue": off,
      "no-console": off,
      // disable when using organizeImiports
      // 'import/order': [
      //   warn,
      //   {
      //     alphabetize: { order: 'asc' },
      //     'newlines-between': 'always',
      //   },
      // ],
      "import/order": off,
      "prefer-destructuring": off,
      "no-await-in-loop": off,
      "spaced-comment": [warn, always, { markers: ["/"] }],
      "object-curly-newline": off,
      "class-methods-use-this": [warn, { enforceForClassFields: false }],
      "no-confusing-arrow": off,
      "implicit-arrow-linebreak": off,
      "function-paren-newline": off,
      "default-case": off,
      "no-param-reassign": off,
      "consistent-return": off,
      "no-useless-return": off,
      "func-names": [warn, never],
      // 'space-before-function-paren': [warn, { anonymous: ignore, named: never }],
      "space-before-function-paren": off,

      "no-void": [warn, { allowAsStatement: true }],
      radix: off,
      "@typescript-eslint/no-unused-vars": off,
      "@typescript-eslint/explicit-function-return-type": off,
      "@typescript-eslint/no-useless-constructor": "error",
      "global-require": off,
      "no-plusplus": [warn, { allowForLoopAfterthoughts: true }],
      "no-constant-condition": [warn, { checkLoops: false }],
      "no-bitwise": off,
      camelcase: [
        warn,
        {
          allow: ["child_process"],
        },
      ],
      "no-inner-declarations": off,
      "no-underscore-dangle": off,
      "no-extend-native": [
        warn,
        { exceptions: ["Array", "Set", "Map", "Promise"] },
      ],
      "no-restricted-globals": off,
      "no-nested-ternary": off,
      "arrow-function": off,
      "new-cap": [
        warn,
        {
          newIsCapExceptions: ["default"],
          // Commands decorators
          capIsNewExceptionPattern: "^Commands\\.*",
        },
      ],
      indent: off,

      // conflicts with prettier (bracket-spacing)
      "object-curly-spacing": off,

      "semi-spacing": off,
      "import/no-duplicates": off,

      //
      // typescript
      //

      "@typescript-eslint/no-namespace": off,
      // see: https://github.com/typescript-eslint/typescript-eslint/issues/2077
      "@typescript-eslint/camelcase": off,
      "@typescript-eslint/no-non-null-assertion": off,
      "@typescript-eslint/no-var-requires": off,
      "@typescript-eslint/no-explicit-any": [warn, { ignoreRestArgs: true }],
      "@typescript-eslint/no-empty-function": [
        warn,
        { allow: ["arrowFunctions", "private-constructors"] },
      ],
      "@typescript-eslint/no-type-alias": off,
      "@typescript-eslint/explicit-member-accessibility": [
        warn,
        {
          accessibility: "no-public",
        },
      ],
      "@typescript-eslint/member-ordering": off,
      "@typescript-eslint/typedef": off,
      "@typescript-eslint/array-type": [warn, { default: "array-simple" }],
      "@typescript-eslint/generic-type-naming": off,
      "@typescript-eslint/no-extraneous-class": [
        warn,
        {
          allowEmpty: true,
          // "@Commands." decorator is used on class with static commands
          allowWithDecorator: true,
        },
      ],
      "@typescript-eslint/no-magic-numbers": off,
      "@typescript-eslint/strict-boolean-expressions": off,
      "@typescript-eslint/restrict-template-expressions": off,
      "@typescript-eslint/no-untyped-public-signature": off,
      "@typescript-eslint/no-require-imports": off,
      "@typescript-eslint/no-parameter-properties": off,
      "@typescript-eslint/parameter-properties": off,
      "max-len": off,
      "@typescript-eslint/explicit-module-boundary-types": off,
      "@typescript-eslint/prefer-readonly-parameter-types": off,
      "@typescript-eslint/unbound-method": [warn, { ignoreStatic: true }],
      "@typescript-eslint/prefer-literal-enum-member": [off],

      // no-explicit-any is enough
      "@typescript-eslint/no-unsafe-member-access": off,
      "@typescript-eslint/no-unsafe-call": off,
      "@typescript-eslint/no-unsafe-return": off,
      "@typescript-eslint/init-declarations": off,

      "@typescript-eslint/lines-between-class-members": [
        warn,
        always,
        { exceptAfterSingleLine: true },
      ],
      "@typescript-eslint/naming-convention": [
        warn,
        {
          selector: "enumMember",
          format: ["UPPER_CASE"],
        },
      ],
      "@typescript-eslint/prefer-enum-initializers": off,

      "@typescript-eslint/object-curly-spacing": [warn, always],

      "@typescript-eslint/sort-type-union-intersection-members": off,

      // allow arrow functions returning void expression
      "@typescript-eslint/no-confusing-void-expression": [
        warn,
        { ignoreArrowShorthand: true },
      ],

      //
      // sonarj
      //

      "sonarjs/cognitive-complexity": off,

      // sometimes assigning to variable and returning it is convenient for debugging
      "sonarjs/prefer-immediate-return": off,

      //
      // unicorn
      //

      "unicorn/import-style": [
        warn,
        {
          styles: {
            "node:path": { named: true, namespace: true },
          },
        },
      ],

      // rule doesn't take vscode EventEmitter into accout
      "unicorn/prefer-event-target": off,

      // sometimes using \\ is shorter
      "unicorn/prefer-string-raw": off,

      "unicorn/switch-case-braces": off,

      // still using CommonJS for modules
      "unicorn/prefer-module": off,

      // too aggressive

      "unicorn/prevent-abbreviations": off,

      // REFACTOR: rename all files to kebab-case and reenable this rule
      "unicorn/filename-case": [
        off,
        {
          case: "camelCase",
        },
      ],

      // triggers on `return undefined;`
      "unicorn/no-useless-undefined": off,

      "unicorn/catch-error-name": [
        warn,
        {
          name: "err",
        },
      ],

      // complains about passing functions to `map`
      "unicorn/no-array-callback-reference": off,

      // will refactor this one day
      "unicorn/no-array-reduce": off,

      // we do use `null` with meaning different from `undefined`
      "unicorn/no-null": off,

      // do not require sorted character classes
      "unicorn/better-regex": [warn, { sortCharacterClasses: false }],

      // do not enforce having group seprators
      // (grepping for number will not work as expected)
      "unicorn/numeric-separators-style": [
        warn,
        { onlyIfContainsSeparator: true },
      ],
      "unicorn/no-await-expression-member": off,

      // allow importing symbol, using it and reexporting it
      "unicorn/prefer-export-from": [warn, { ignoreUsedVariables: true }],
    },
  },
);
