# Agent instructions for vscode-qcfg

This is the entry point (prompt) for AI agents when developing code in the `vscode-qcfg` package. Read this file before writing or modifying source in this package.

For monorepo-wide instructions, see the root [AGENTS.md](../../AGENTS.md). Also read dependency instructions:

- [packages/qcfg-js-vscode/AGENTS.md](../qcfg-js-vscode/AGENTS.md)
- [packages/qcfg-js-node/AGENTS.md](../qcfg-js-node/AGENTS.md)
- [packages/qcfg-js-typescript/AGENTS.md](../qcfg-js-typescript/AGENTS.md)

## Package overview

`vscode-qcfg` — main personal VSCode extension. A large, modular extension with features including custom task system, tree-sitter navigation, remote client-server API, custom navigation history, and many smaller utilities.

## Source layout

- `src/extension/modules/` — auto-activated feature modules. Each file exports an `activate()` function. The file `src/extension/allModules.ts` is auto-generated from this directory during the build (no manual action needed when adding or removing modules).
- `src/extension/` — extension core, activation, shared infrastructure.
- `src/library/` — internal library utilities used by modules.
- `src/cmd/` — standalone command scripts.
- `src/tools/` — build-time tooling.

## Key conventions

- **Module system**: each module in `src/extension/modules/` is self-contained with its own `activate()`. `src/extension/allModules.ts` is regenerated automatically by the build — do not edit it by hand.
- **Proposed APIs**: this extension uses many VSCode proposed APIs — see `enabledApiProposals` in `package.json`. Run the `dts` task after adding new proposals.
- **Interop**: `src/interop.ts` is exported via `package.json` `exports` for cross-extension communication.

## Verification

Manual testing of VSCode extensions is not possible from the agent. After non-trivial changes, run the `release` task from this package directory.
