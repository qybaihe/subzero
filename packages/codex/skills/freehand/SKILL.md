---
name: freehand
description: Delegate well-scoped coding, exploration, or verification tasks to a Subzero FreeHand-style subagent via mcp__subzero__delegate. Use when a task benefits from an isolated minimal-loop agent with a single sandboxed bash tool and self-managed context.
---

# Subzero FreeHand Delegation

Subzero runs `@subzero/core` in a separate MCP process: a minimal system prompt, one `bash` tool executed through `codex sandbox --permission-profile :workspace`, model-editable `transcript.json` context, and a per-turn `[harness]` meter. There is no threshold auto-compaction and no interactive user inside the subagent.

## When to delegate

- Focused implementation tasks with clear acceptance criteria and a verification command.
- Repository exploration, log or test-failure triage, and summarizing findings across many files.
- Independent verification or review of a patch in an isolated loop.
- Long-running tasks that would otherwise fill the parent context with tool output.

Do not delegate trivial single-command lookups, tasks requiring interactive user approval, or tasks for weak/lower-tier models (Subzero's policy bypasses them; use native `spawn_agent` instead).

## Writing a self-contained task brief

The subagent cannot see the parent conversation. Every `task` brief must include:

1. **Goal**: the exact outcome to produce.
2. **Context**: relevant file paths, modules, error messages, and constraints (the subagent starts in `workdir`).
3. **Boundaries**: what not to touch; bash runs inside `codex sandbox` with workspace write access and no direct network access.
4. **Verification**: exact commands to run (for example `pnpm -C packages/core test`) and what passing looks like.
5. **Handoff contract**: ask for a concise final reply listing the summary, changed or produced file paths, verification results, and any remaining risks.

## Tool usage

Call `mcp__subzero__delegate` with:

- `task` or `tasks` (required, mutually exclusive): pass `task` for one child, or `tasks` (1-8 items with `name`, `task`, and optional `workdir`, `model`, `isolation`) to run parallel children bounded by `SUBZERO_MAX_CONCURRENCY` (default 4).
- `workdir` (optional once SessionStart has run; pass it when known): the current workspace's absolute path. Codex launches plugin MCP servers from its plugin cache (`$CODEX_HOME/plugins/cache/...`), never from your repository, so pass the current workspace's absolute path when you know it. When omitted, Subzero falls back to `SUBZERO_WORKDIR`, then the project directory recorded for the current Codex session by the plugin's `SessionStart` hook (`$CODEX_HOME/subzero/sessions/<session_id>.json`, matched by this MCP server's Codex parent PID). If neither is available (for example, before the hook is trusted in `/hooks` or when `codex exec` runs without `--dangerously-bypass-hook-trust`), the call returns a tool error asking you to pass `workdir` or approve the `SessionStart` hook. An explicit path must stay inside this session's workspace or `SUBZERO_CODEX_ALLOWED_ROOTS` unless `SUBZERO_CODEX_ALLOW_OUTSIDE_WORKDIR=1` is set.
- `isolation` (optional): `"shared"` (default) edits `workdir` directly. `"worktree"` runs inside a detached git worktree under `<os.tmpdir()>/subzero-codex/<uuid>/worktree`, still inside `codex sandbox --permission-profile :workspace`. Dirty worktrees are preserved and reported with `worktree_changed_files`, `patch: <sessionDir>/changes.patch`, and `worktree: <preservedWorktreePath>`; apply the patch in the main checkout to land the changes.
- `model` (optional): model ID or `provider/model` override (for example `gpt-5.1` or `anthropic/claude-sonnet-4-5`).
- `max_turns` (optional): maximum model turns before stopping.
- `max_cost_usd` (optional): USD budget cap when model pricing is known (`SUBZERO_PRICE_INPUT` / `SUBZERO_PRICE_CACHED_INPUT` / `SUBZERO_PRICE_CACHE_WRITE` / `SUBZERO_PRICE_OUTPUT`, USD per 1M tokens).
- `max_duration_s` (optional): wall-clock cap in seconds (1-86400). When reached, the run stops with `max_duration` without marking the tool call as an error.

The tool returns plain text containing the stop status, transcript path, the subagent's final handoff summary, and the final `[harness]` meter line. Batch calls return a `### <name>` section per child. All delegations get isolated transcripts under `<os.tmpdir()>/subzero-codex/<uuid>/transcript.json`, outside your repository.
