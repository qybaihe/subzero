# Codex sandboxed delegation

An OpenAI Codex user installs the Subzero plugin and delegates a task to `mcp__subzero__delegate`. Subzero runs the child loop through `@subzero/mcp` and executes bash inside `codex sandbox --permission-profile :workspace`.

## Sub-features

- `codex-plugin-install` registers the plugin through a local marketplace.
- `codex-sandbox-exec` confines child writes to the workspace and strips secret environment variables.
- `codex-timeout-abort` kills timed-out commands and honors MCP cancellation.
- `codex-workdir-guard` rejects omitted workdirs from the plugin cache and blocks paths outside the allowed workspace root.

## How to get to it (user POV)

- Run `codex plugin marketplace add <dir>` and `codex plugin add subzero@<market>`, then ask Codex to use `mcp__subzero__delegate` with the workspace `workdir`.

## Driving it with Codex CLI

Preconditions:

- `pnpm -r build` has completed.
- `codex` is on `PATH` or `SUBZERO_CODEX_BIN` points to the Codex binary.

- **Run suite.** Execute `pnpm -C packages/codex test`. All tests in `test/plugin-install.test.ts`, `test/mcp-server.test.ts`, `test/sandbox.test.ts`, and `test/workdir.test.ts` pass.

## Gotchas

- Codex launches legacy plugin MCP servers with `cwd` set to the plugin cache directory. Always pass an explicit absolute `workdir` inside the user's workspace.
- Codex strips `wire_api = "chat"` in newer releases for its own config, but Subzero honors `wire_api = "chat"` in `[model_providers]` for Chat-only gateways.
