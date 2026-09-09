// @ts-check

import { default as config } from "@sergei-dyshel/prettier-config";

/** @type {import("prettier").Config} */
export default {
  ...config,
  printWidth: 80,
  overrides: [
    ...(config.overrides ?? []),
    {
      files: "eslint.config.mjs",
      options: {
        quoteProps: "consistent",
      },
    },
  ],
};
