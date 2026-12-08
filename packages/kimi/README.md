# `@subzero/kimi`

Kimi Code v2.8+ plugin that brings Subzero FreeHand-style minimal-loop subagents to the Kimi Code CLI.

The main agent keeps its full interactive toolset, while delegated subagents run through `mcp__subzero__delegate` in `@subzero/core` (via `@subzero/mcp`) with:

- **Single `bash(command, timeout_s?, description)` tool** with model-chosen timeouts (1–86400s, default 120s).
- **~200-word descriptive system prompt** with no prescriptive workflow rules or approval pauses.
- **Self-editable `transcript.json`** per isolated session under `os.tmpdir()/subzero-mcp/<uuid>/`, with automatic rollback to the last accepted snapshot if the provider rejects an edit with HTTP 400, and **no threshold-based auto-compaction**.
- **Per-turn `[harness]` meter** reporting turn count, context tokens, cached/total input, output, cost, and elapsed time.

## Contents

| Path | Purpose |
| --- | --- |
| `kimi.plugin.json` | Plugin manifest declaring `agents`, `skills`, `hooks`, and `mcpServers` |
| `skills/freehand/SKILL.md` | Native Kimi skill teaching the parent agent when and how to call `mcp__subzero__delegate` |
| `agents/freehand.md` | Kimi-native `freehand` subagent profile fallback (`tools: [Bash]`) |
| `hooks/pre-tool-use.mjs` | Zero-dependency `PreToolUse` hook that optionally denies `Agent` / `AgentSwarm` and redirects the model to `mcp__subzero__delegate` |
| `scripts/install.mjs` | Zero-dependency native installer for `$KIMI_CODE_HOME/plugins/managed/subzero/` |
| `dist/mcp-server.js` | Self-contained bundled MCP stdio server (no external `node_modules` required) |
| `mcp.json` | Reference MCP stdio configuration wiring `subzero` to `./dist/mcp-server.js` |

## Prerequisites

Install workspace dependencies and build the plugin bundle first:

```bash
pnpm install
pnpm -C packages/core build
pnpm -C packages/mcp build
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

### Option A: Native installer script (recommended)

```bash
node packages/kimi/scripts/install.mjs
```

To also reroute built-in `Agent` / `AgentSwarm` delegations to Subzero in one step:

```bash
node packages/kimi/scripts/install.mjs --route-agent
```

The installer:

1. Copies `kimi.plugin.json`, `agents/`, `skills/`, `hooks/`, `dist/` (plus `package.json`, `mcp.json`, and `README.md`) into `$KIMI_CODE_HOME/plugins/managed/subzero/` via a staging directory and atomic swap.
2. Atomically upserts the `subzero` record in `$KIMI_CODE_HOME/plugins/installed.json` (`version: 1`), preserving all other installed plugins and your existing `enabled` / `installedAt` state.
3. Registers the canonical `subzero` stdio server in `$KIMI_CODE_HOME/mcp.json` so the tool appears as **`mcp__subzero__delegate`**, and disables the duplicate plugin-scoped MCP instance (`plugin-subzero:subzero`, which Kimi would otherwise expose as `mcp__plugin-subzero_subzero__delegate`) in the plugin record's `capabilities`.

Flags:

| Flag | Effect |
| --- | --- |
| `--home <dir>` | Install into `<dir>` instead of `$KIMI_CODE_HOME` (default `~/.kimi-code`) |
| `--route-agent` | Set `"routeAgent": true` in `$KIMI_CODE_HOME/subzero.json` (preserving other keys) |
| `--no-mcp` | Skip editing `$KIMI_CODE_HOME/mcp.json` and keep the plugin-scoped MCP server enabled |

Restart Kimi Code or run `/reload`, then verify with `/plugins info subzero` and `/mcp`.

### Option B: Interactive `/plugins install`

```text
/plugins install /absolute/path/to/subzero/packages/kimi
/reload
```

Interactive installation registers the MCP server under Kimi's plugin runtime name (`plugin-subzero:subzero`), so the tool is exposed as `mcp__plugin-subzero_subzero__delegate`. Use Option A if you want the canonical `mcp__subzero__delegate` tool name.

### Option C: Manual MCP + agent setup

1. Copy `mcpServers.subzero` from `mcp.json` into `~/.kimi-code/mcp.json` (or `$KIMI_CODE_HOME/mcp.json`), replacing `./dist/mcp-server.js` with the absolute path printed by:

   ```bash
   node -e "console.log(require('node:path').join(require('node:path').dirname(require.resolve('@subzero/kimi/package.json')), 'dist/mcp-server.js'))"
   ```

2. Copy `agents/freehand.md` into `$KIMI_CODE_HOME/agents/freehand.md` and `skills/freehand/` into `$KIMI_CODE_HOME/skills/freehand/`.
3. Start a new session or run `/reload`.

## Delegation routing (`@subzero/core` loop vs. native profile fallback)

There are two ways to run FreeHand-style subagents in Kimi Code:

1. **`mcp__subzero__delegate` (recommended):** runs the `@subzero/core` minimal loop with a self-editable `transcript.json`, no threshold auto-compaction, and a per-turn `[harness]` meter. The bundled `freehand` skill (`skills/freehand/SKILL.md`) is always active once the plugin is installed and instructs the parent Kimi agent to call `mcp__subzero__delegate` directly with a self-contained `task` and the current workspace `workdir`.
2. **`agents/freehand.md` (native profile fallback):** runs the same FreeHand prompt inside Kimi's native subagent runtime via `Agent(subagent_type="freehand", ...)`. Use this when the MCP server is unavailable or unconfigured.

By default, `Agent` / `AgentSwarm` calls are **not** blocked, so native `explore`, `plan`, and `coder` delegations keep working until you opt in. Enable deny-and-redirect routing in any of these ways:

```bash
node packages/kimi/scripts/install.mjs --route-agent
```

```bash
export SUBZERO_KIMI_ROUTE_AGENT=1
```

or in `~/.kimi-code/subzero.json` (or `$KIMI_CODE_HOME/subzero.json`; project-level files are never read):

```json
{
  "routeAgent": true,
  "targetAgent": "freehand",
  "fromAgents": ["coder"],
  "deniedModels": ["deepseek-v4.1-flash", "claude-sonnet-5-5", "gpt-6-sol"]
}
```

`SUBZERO_KIMI_ROUTE_AGENT=0` always overrides the config file and disables rerouting.

When routing is enabled, `hooks/pre-tool-use.mjs` returns Kimi v2.8.1's native `PreToolUse` deny payload:

```json
{
  "hookSpecificOutput": {
    "hookEventName": "PreToolUse",
    "permissionDecision": "deny",
    "permissionDecisionReason": "Subzero routed this delegation to the minimal FreeHand loop. Call mcp__subzero__delegate with { task: <complete self-contained task prompt>, workdir: <current workspace path> } instead of Agent/AgentSwarm."
  }
}
```

Kimi blocks the `Agent` / `AgentSwarm` call and feeds `permissionDecisionReason` back to the model, which immediately retries on `mcp__subzero__delegate` instead of entering Kimi's internal 85%-compaction subagent loop.

Safety rules:

- Only `coder` (or an omitted `subagent_type`, or profiles listed in `fromAgents`) is rerouted. `explore`, `plan`, explicit `subagent_type="freehand"`, and other custom profiles pass through.
- `Agent` calls with `resume` and `AgentSwarm` calls without new `items` pass through unchanged.
- Known lower-tier models (such as `deepseek-chat`, `claude-sonnet-4-5`, `claude-haiku-4-5`, `gpt-6-sol`, `gpt-5-mini`, `kimi-k2`, and `gemini-2.5-flash`) pass through to Kimi's native subagent instead of being rerouted into an MCP run that auto policy would bypass. Set `"policy": "always"` in `subzero.json` or `SUBZERO_POLICY=always`, or list the model in `allowedModels`, to reroute them anyway.
- When `allowedModels` is set, only matching models are rerouted; `deniedModels` always pass through to Kimi's native subagent.

## MCP timeout configuration (`[mcp] tool_timeout_ms`)

Kimi Code kills MCP tool calls after **60 seconds by default**, which is too short for unattended coding subagents.

`mcp.json`, `scripts/install.mjs`, and `kimi.plugin.json` set `"toolTimeoutMs": 3600000` (1 hour) and `"deferred": false` on the `subzero` server so `mcp__subzero__delegate` stays in the top-level tool list and can run long tasks.

To change the global default for all MCP servers, edit `$KIMI_CODE_HOME/config.toml`:

```toml
[mcp]
tool_timeout_ms = 3600000
```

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

For parallel work, pass `tasks` (1-8 items with `name`, `task`, and optional `workdir`, `model`, `isolation`) instead of `task`. Children share a concurrency semaphore (`SUBZERO_MAX_CONCURRENCY`, default 4). Pass `isolation: "worktree"` to run in a detached git worktree and receive `changes.patch` plus the preserved worktree path, and `max_duration_s` (1-86400) to cap wall-clock time. Transient model API failures retry with exponential backoff (`SUBZERO_MAX_RETRIES`, default 2; `SUBZERO_RETRY_BASE_MS`, default 500), and stalled SSE streams fail after `SUBZERO_STREAM_IDLE_TIMEOUT_MS` (default 300000).
