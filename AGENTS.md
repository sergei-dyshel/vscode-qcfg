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

## Config-gated features

User-facing settings are declared centrally in [src/library/configuration.ts](src/library/configuration.ts) using the `Config` API from `@sergei-dyshel/vscode/config` ([packages/qcfg-js-vscode/src/config/config.ts](../qcfg-js-vscode/src/config/config.ts)). Modules read those settings to gate features.

### Declare a setting

In `src/library/configuration.ts`, add a section with one or more properties:

```typescript
gtags: Config.section({
  title: "Gtags",
  properties: {
    enabled: Config.property({
      schema: Config.boolean(false), // default value
      description: "Enable Gtags features",
    }),
    workspaceSymbols: Config.property({
      schema: Config.boolean(false),
      description: "Use gtags as workspace symbols provider",
    }),
  },
}),
```

### Consume a setting in a module

```typescript
const config = configuration.gtags;

config.enabled.get(); // current value
config.enabled.onDidChange(callback); // react to changes
```

### Reference implementation

[src/extension/modules/autoResize.ts](src/extension/modules/autoResize.ts) shows the canonical "config-gated feature" shape:

- An `enabled` config property declared in `configuration.ts`.
- A module-level `featureEnabled` cache that mirrors the current value.
- An `updateEnabled()` handler that updates the cache and logs transitions.
- `activate()` subscribes via `config.enabled.onDidChange(updateEnabled)` (and `config.steps.onDidChange(...)` for related properties).
- Feature-gated callbacks check the cached `featureEnabled` variable; one-shot paths can also call `.get()` directly.

Follow this shape when adding a new config-gated feature.

## Verification

Manual testing of VSCode extensions is not possible from the agent. After non-trivial changes, run the `release` task from this package directory.
