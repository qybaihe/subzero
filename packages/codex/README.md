# @subzero/codex

OpenAI Codex plugin that delegates tasks to FreeHand-style subagents running on `@subzero/core`.

Each subagent runs inside the shared `@subzero/mcp` stdio server. Bash commands execute through `codex sandbox --permission-profile :workspace`, so the subagent inherits Codex's Seatbelt or Landlock sandbox.

## Prerequisites

- Node.js 22.19 or newer.
- OpenAI Codex CLI 0.173.0 or newer.
- An API key in `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `SUBZERO_API_KEY`, or an `env_key` referenced by `[model_providers]` in `~/.codex/config.toml`. Subzero does not read ChatGPT OAuth tokens from `~/.codex/auth.json`.

## Install from a local checkout

1. Build the workspace packages.

   ```bash
   pnpm install
   pnpm -r build
   ```

2. Create a local marketplace directory that points to `packages/codex`.

   ```bash
   MARKET_DIR=$(mktemp -d)
   mkdir -p "$MARKET_DIR/.agents/plugins" "$MARKET_DIR/plugins"
   ln -s "$(pwd)/packages/codex" "$MARKET_DIR/plugins/subzero"
   cat > "$MARKET_DIR/.agents/plugins/marketplace.json" <<'EOF'
   {
     "name": "subzero-local",
     "plugins": [
       { "name": "subzero", "source": { "source": "local", "path": "./plugins/subzero" } }
     ]
   }
   EOF
   ```

3. Register the marketplace and enable the plugin.

   ```bash
   codex plugin marketplace add "$MARKET_DIR" --json
   codex plugin add subzero@subzero-local --json
   codex mcp list --json
   ```

Codex exposes the MCP tool as `mcp__subzero__delegate` and the bundled skill as `subzero:freehand`. The `.mcp.json` file sets `default_tools_approval_mode` to `"approve"` and `tool_timeout_sec` to `3600`, so Codex does not prompt for approval or cut off long runs at its 300-second default.

## Optional routing hook

`hooks/hooks.json` registers a `PreToolUse` hook for native `spawn_agent` calls. The hook does nothing unless you set `SUBZERO_REDIRECT_NATIVE=1`. When enabled and trusted in Codex's `/hooks` menu, it blocks native `spawn_agent` calls and tells the parent model to call `mcp__subzero__delegate` instead.

## Session files

Each run writes `transcript.json` and spilled tool outputs under `os.tmpdir()/subzero-codex/<uuid>/`. Subzero never writes session files into your repository.

## Verify

```bash
pnpm -C packages/codex typecheck
pnpm -C packages/codex build
pnpm -C packages/codex test
```

The test suite validates the plugin manifests and runs the built MCP server against a mock OpenAI Responses endpoint with the real `codex sandbox` binary when Codex is installed.
