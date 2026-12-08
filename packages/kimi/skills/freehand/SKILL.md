---
name: freehand
description: Delegate self-contained coding, debugging, or repository investigation tasks to Subzero's minimal FreeHand loop via mcp__subzero__delegate. Prefer it over Agent/AgentSwarm for unattended subagent work that benefits from a single Bash tool, an editable transcript.json with no threshold auto-compaction, and a per-turn [harness] token/cost meter.
---

# Subzero FreeHand Delegation

Use `mcp__subzero__delegate` (backed by `@subzero/core`) to run an unattended subagent in an isolated session.

## When to use

- A well-scoped implementation, bug fix, test run, or codebase investigation that can run without asking the user questions.
- Long-running work where you want a per-turn `[harness]` meter (turn, context tokens, cached/total input, output, cost, elapsed time) instead of opaque subagent compaction.

Keep interactive planning, ambiguous product decisions, and quick one-line lookups in the main session.

## How to call `mcp__subzero__delegate`

Call the tool directly (do not wrap it in `Agent` or `AgentSwarm`):

```json
{
  "task": "<complete self-contained task brief>",
  "workdir": "<absolute path to the current workspace>",
  "max_turns": 50
}
```

- `workdir`: always pass the absolute path of the current workspace so the subagent edits the right checkout.
- `task`: make it self-contained. The subagent cannot see this conversation, so include:
  - Goal and expected behavior.
  - Exact file paths, symbols, and constraints it must respect.
  - Verification commands it must run and what output proves success.
  - What to put in the final handoff report.
- Parallel batching: pass `tasks` (1-8 items with optional `name`, `task`, `workdir`, `model`, `isolation`) instead of `task` to run independent subagents in parallel, bounded by `SUBZERO_MAX_CONCURRENCY` (default 4). Do not pass both `task` and `tasks`.
- Isolation: `isolation: "worktree"` runs the child in a detached git worktree under the session directory and returns `worktree_changed_files`, `patch: <changes.patch>`, and `worktree: <preservedWorktreePath>` when files changed.
- Optional budgets: `max_turns` (integer), `max_cost_usd` (number), and `max_duration_s` (integer seconds, 1-86400) stop runaway loops; `model` overrides the default subagent model.

## What the subagent gets

- One `bash(command, timeout_s?, description)` tool with model-chosen timeouts (1–86400s, default 120s).
- A ~200-word descriptive system prompt with no prescriptive workflow phases or approval prompts.
- A self-editable `transcript.json` under `os.tmpdir()/subzero-mcp/<uuid>/` with rollback on rejected edits and no threshold-based auto-compaction.

The tool returns the subagent's final handoff text, run status, transcript path, and final `[harness]` meter line. Relay failures or unfinished verification back to the user accurately.

## Native profile fallback

If `mcp__subzero__delegate` is unavailable (for example, the MCP server has no provider configured), fall back to Kimi's native profile `Agent(subagent_type="freehand", ...)`. That profile uses the same FreeHand prompt inside Kimi's native subagent runtime.
