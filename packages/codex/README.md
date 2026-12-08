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

## Workspace root and sandbox boundaries

Codex starts legacy `.codex-plugin` MCP servers with `cwd` inside `$CODEX_HOME/plugins/cache/...`, never in your repository. To avoid passing `workdir` on every call, the plugin registers a `SessionStart` hook (`hooks/session-start.mjs`) that runs as a child of the session's Codex process and atomically writes `{ session_id, cwd, codex_pid, updated_at }` to `$CODEX_HOME/subzero/sessions/<session_id>.json` (directories `0700`, files `0600`). The hook never blocks session startup on error.

When `workdir` is omitted and the MCP server launched from a plugin cache or system directory, `delegate` resolves the workspace in this order:

1. `SUBZERO_WORKDIR`, if set.
2. The `cwd` recorded in `$CODEX_HOME/subzero/sessions/<session_id>.json` whose `codex_pid` matches this MCP server's Codex parent (walking the POSIX ancestor PID chain via `ps`; freshest `updated_at` wins when a Codex process has multiple session records), provided the directory still exists and is not a system root or Codex plugin cache directory. Concurrent Codex sessions sharing one `CODEX_HOME` never read each other's workspace records.
3. Otherwise the call returns a tool error telling you to pass `workdir`, trust the `SessionStart` hook, or set `SUBZERO_WORKDIR`. Subzero never falls back to running bash in the plugin cache.

### Hook trust in Codex 0.173.0

`codex plugin marketplace add` and `codex plugin add` only set `[plugins."subzero@<marketplace>"] enabled = true` in `$CODEX_HOME/config.toml`; they do not prompt for hook trust or auto-trust plugin hooks.

- **Interactive TUI (`codex`)**: open the `/hooks` menu and approve/trust Subzero's `SessionStart` hook. Codex persists a hash of the hook definition; if the plugin's hook files change on upgrade, Codex requires approval again. Until trusted (and on the first session before approval), pass `workdir` explicitly.
- **Non-interactive (`codex exec`)**: untrusted hooks are skipped silently. Pass `--dangerously-bypass-hook-trust` (or set `bypass_hook_trust = true` under `[hooks]` in `config.toml` for vetted automation) so `SessionStart` runs and records the project directory before `delegate` is called.

Because `codex sandbox --permission-profile :workspace -C <workdir>` grants write access to the entire `<workdir>` tree, `workdir` (resolved through symlinks) must stay inside the session workspace root or the colon-separated `SUBZERO_CODEX_ALLOWED_ROOTS` list. Set `SUBZERO_CODEX_ALLOW_OUTSIDE_WORKDIR=1` only if you intentionally want to allow delegating into parent or sibling directories.

`delegate` accepts either a single `task` or a `tasks` batch (1-8 items) that runs in parallel under a shared semaphore (`SUBZERO_MAX_CONCURRENCY`, default 4). Pass `isolation: "worktree"` to run in a detached git worktree under `<os.tmpdir()>/subzero-codex/<uuid>/worktree`; Subzero validates the requested `workdir` against the session workspace boundary before creating the worktree, then runs bash in the worktree via `codex sandbox --permission-profile :workspace`. Dirty worktrees are preserved with `changes.patch` so you can inspect or `git apply` them. Use `max_duration_s` (1-86400 seconds) to cap wall-clock time alongside `max_turns` and `max_cost_usd`.

Sandboxed bash commands run with a scrubbed environment: API keys, tokens, credentials, `DATABASE_URL`-style connection strings, and every `env_key` declared under `[model_providers]` in `config.toml` are removed unless `SUBZERO_BASH_INHERIT_SECRETS=1` is set. `codex sandbox` itself runs with an isolated empty `CODEX_HOME` under the temp directory, because Codex CLI parses `config.toml` on startup and rejects custom `wire_api = "chat"` providers even for `codex sandbox`.

Custom providers with `wire_api = "chat"` in `config.toml` (or `SUBZERO_PROVIDER=openai-chat`) use the OpenAI Chat Completions endpoint (`/chat/completions`). Set `SUBZERO_PRICE_INPUT`, `SUBZERO_PRICE_CACHED_INPUT`, `SUBZERO_PRICE_CACHE_WRITE`, and `SUBZERO_PRICE_OUTPUT` (USD per 1M tokens) to enable dollar cost metering and `max_cost_usd` enforcement for custom providers.

## Hooks

- `SessionStart` records the current project directory for automatic `workdir` resolution, as described above.
- `PreToolUse` matches native `spawn_agent` calls and does nothing unless you set `SUBZERO_REDIRECT_NATIVE=1`. When enabled and trusted, it blocks native `spawn_agent` calls and tells the parent model to call `mcp__subzero__delegate` instead.

## Session files

Each run writes `transcript.json` and spilled tool outputs under `os.tmpdir()/subzero-codex/<uuid>/`. Subzero never writes session files into your repository.

## Verify

```bash
pnpm -C packages/codex typecheck
pnpm -C packages/codex build
pnpm -C packages/codex test
```

The test suite validates the plugin manifests, unit-tests the `SessionStart` hook and per-session workdir resolution (including concurrent sessions with distinct `codex_pid`s), and, when Codex is installed, installs the plugin into an isolated `CODEX_HOME` and runs real `codex exec` sessions (single and concurrent) against a local mock Responses endpoint to verify the hook/MCP parent-PID relationship and that `delegate` without `workdir` executes `codex sandbox` bash in that session's project directory.
