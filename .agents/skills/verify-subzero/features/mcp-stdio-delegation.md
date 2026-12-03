# Standalone MCP and Kimi delegation

A user connects `@subzero/mcp` or the `@subzero/kimi` plugin to an MCP-capable host and calls the `delegate` tool. Subzero runs an isolated child loop over OpenAI Chat, OpenAI Responses, or Anthropic Messages.

## Sub-features

- `mcp-stdio` negotiates `server/discover`, `initialize`, and `tools/call` over stdio.
- `mcp-rollback` restores the pre-edit transcript when the provider returns HTTP 400.
- `kimi-standalone` starts the bundled `dist/mcp-server.js` from a packed plugin without `node_modules`.
- `kimi-hook` rewrites `Agent` and `AgentSwarm` calls to `subagent_type: "freehand"` when enabled.

## How to get to it (user POV)

- Add `subzero-mcp` to the host's MCP configuration, or install `packages/kimi` in Kimi Code with `/plugins install`.

## Driving it with MCP stdio client

Preconditions:

- `pnpm -r build` has completed.

- **Run suite.** Execute `pnpm -C packages/mcp test && pnpm -C packages/kimi test`. All stdio, provider, bash, manifest, and hook tests pass.

## Gotchas

- Importing `@subzero/mcp` starts no server; the executable entry is `dist/cli.js` (or the bundled `dist/mcp-server.js` in `@subzero/kimi`).
- MCP cancellation notifications do not receive a result frame per the MCP specification. Assert process termination and server responsiveness instead of waiting for a cancelled call's result.
