# `@subzero/kimi`

Kimi Code plugin that brings Subzero FreeHand-style minimal-loop subagents to Kimi Code CLI.

The main agent keeps its full interactive toolset, while delegated subagents run in `@subzero/mcp` with:

- **Single `bash(command, timeout_s?, description)` tool** with model-chosen timeouts (1–86400s, default 120s).
- **~200-word descriptive system prompt** with no prescriptive workflow rules or approval pauses.
- **Self-editable `transcript.json`** per isolated session under `os.tmpdir()/subzero-mcp/<uuid>/`, with automatic rollback to the last accepted snapshot if the provider rejects an edit with HTTP 400.
- **Per-turn `[harness]` meter** reporting turn count, context tokens, cached/total input, output, cost, and elapsed time.

## Contents

| Path | Purpose |
| --- | --- |
| `kimi.plugin.json` | Plugin manifest declaring `agents`, `hooks`, and `mcpServers` |
| `agents/freehand.md` | `freehand` subagent profile (`tools: [Bash]`) with the FreeHand prompt and handoff contract |
| `hooks/pre-tool-use.mjs` | Zero-dependency `PreToolUse` hook that optionally rewrites `Agent` / `AgentSwarm` `subagent_type` to `freehand` |
| `dist/mcp-server.js` | Self-contained bundled MCP stdio server (no external `node_modules` required) |
| `mcp.json` | Reference MCP stdio configuration wiring `subzero` to `./dist/mcp-server.js` |

## Prerequisites

Install workspace dependencies and build the plugin bundle first:

```bash
pnpm install
pnpm -C packages/kimi build
```

Configure a model provider for the MCP server via environment variables (inherited by the stdio child process):

| Variable | Description |
| --- | --- |
| `SUBZERO_PROVIDER` | `openai-chat`, `openai-responses` (or `openai`), or `anthropic` (auto-inferred when unset) |
| `SUBZERO_MODEL` | Default model ID (override per call with `delegate.model`) |
| `SUBZERO_API_BASE` | API base URL, e.g. `https://api.openai.com/v1`, `https://api.deepseek.com/v1`, `https://api.moonshot.ai/v1` |
| `SUBZERO_API_KEY` | API key (falls back to `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `DEEPSEEK_API_KEY`, or `MOONSHOT_API_KEY`) |
| `SUBZERO_STREAM` | `true` (default) for SSE streaming, `false` for plain JSON responses |

## Installation

### Option A: Kimi Code plugin (recommended)

In Kimi Code CLI, install the plugin directory and reload:

```text
/plugins install /absolute/path/to/subzero/packages/kimi
/reload
```

Verify the manifest and MCP server in `/plugins info subzero` and `/mcp`. The `delegate` tool appears as `mcp__subzero__delegate`, and you can ask the main agent to delegate to `subagent_type="freehand"`.

> Local installations are copied to `$KIMI_CODE_HOME/plugins/managed/subzero/`. Re-run `/plugins install` after rebuilding or editing the plugin.

### Option B: Manual MCP + agent setup

1. Copy `mcpServers.subzero` from `mcp.json` into `~/.kimi-code/mcp.json` (or `$KIMI_CODE_HOME/mcp.json`), replacing `./dist/mcp-server.js` with the absolute path printed by:

   ```bash
   node -e "console.log(require('node:path').join(require('node:path').dirname(require.resolve('@subzero/kimi/package.json')), 'dist/mcp-server.js'))"
   ```

2. Copy `agents/freehand.md` into `~/.kimi-code/agents/freehand.md`.
3. Start a new session or run `/reload`.

## MCP timeout configuration (`[mcp] tool_timeout_ms`)

Kimi Code kills MCP tool calls after **60 seconds by default**, which is too short for unattended coding subagents.

`mcp.json` and `kimi.plugin.json` set `"toolTimeoutMs": 3600000` (1 hour) and `"deferred": false` on the `subzero` server so `mcp__subzero__delegate` is always in the top-level tool list and allowed to run long tasks.

To change the global default for all MCP servers, edit `~/.kimi-code/config.toml`:

```toml
[mcp]
# Single MCP tool-call timeout in milliseconds (default: 60000)
tool_timeout_ms = 3600000
# Keep plugin/MCP tools in the top-level tool list instead of on-demand loading
default_deferred = false
```

Timeout precedence (highest first):

1. Per-server `toolTimeoutMs` in `mcp.json` / `kimi.plugin.json`
2. `KIMI_MCP_TOOL_TIMEOUT_MS` environment variable
3. `[mcp] tool_timeout_ms` in `config.toml`
4. Built-in default (`60000` ms)

## Optional: route built-in `Agent` / `AgentSwarm` calls to `freehand`

The bundled `PreToolUse` hook (`hooks/pre-tool-use.mjs`) is **disabled by default** and safely passes all calls through until explicitly enabled.

Enable it either with an environment variable:

```bash
export SUBZERO_KIMI_ROUTE_AGENT=1
```

or with a user-level config file at `~/.kimi-code/subzero.json` (project-level files are never read):

```json
{
  "routeAgent": true,
  "targetAgent": "freehand",
  "fromAgents": ["coder"],
  "deniedModels": ["deepseek-v4.1-flash", "claude-sonnet-5-5", "gpt-6-sol"]
}
```

`SUBZERO_KIMI_ROUTE_AGENT=0` always overrides the config file and disables rewriting.

Safety rules:

- Only `coder` (or an omitted `subagent_type`, or profiles listed in `fromAgents`) is rewritten. `explore`, `plan`, and other custom profiles are never touched.
- `Agent` calls with `resume` and `AgentSwarm` calls without new `items` pass through unchanged.
- When `allowedModels` is set, only matching models are routed; `deniedModels` always pass through to Kimi's native subagent.

## Using the `delegate` MCP tool directly

```json
{
  "task": "Fix the failing unit test in packages/core/test/meter.test.ts and verify with pnpm -C packages/core test.",
  "workdir": "/absolute/path/to/repo",
  "max_turns": 50,
  "max_cost_usd": 2.0
}
```

The tool returns plain text containing the subagent's final handoff summary, run status, transcript path, and final `[harness]` meter line.
