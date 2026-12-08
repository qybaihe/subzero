# @subzero/pi

`@subzero/pi` is a native Pi extension that adds a FreeHand-style subagent tool powered by `@subzero/core`.

Each child runs a minimal loop with one tool, `bash(command, timeout_s, description)`. The child can edit its own `transcript.json` to trim context. After each turn, the loop appends a `[harness]` meter line with context size, token counts, dollar cost, and elapsed time. The child has no interactive user and returns one final handoff message.

## Install

Build the workspace dependencies and this package, then install the local directory into Pi (verified against `pi` v1.7.0):

```bash
pnpm install
pnpm -C packages/core build
pnpm -C packages/pi build
pi install /absolute/path/to/subzero/packages/pi
```

`pi install` records the package in `~/.pi/agent/settings.json` and loads `./dist/index.js` via the `pi.extensions` manifest in `package.json`. Local directories are loaded in place rather than copied, so rerun `pnpm -C packages/pi build` after editing the source.

To install from npm instead, run:

```bash
pi install npm:@subzero/pi
```

To install only for the current project (`.pi/settings.json`), pass `--local` / `-l`:

```bash
pi install -l /absolute/path/to/subzero/packages/pi
```

To try the built extension for a single invocation without changing settings, use `-e`:

```bash
pi -e /absolute/path/to/subzero/packages/pi/dist/index.js
```

## TUI rendering

`@subzero/pi` renders native Pi tool cards using `@earendil-works/pi-tui` and Pi's theme tokens (`toolTitle`, `accent`, `muted`, `dim`, `success`, `warning`, `error`).

### Call header

- Single mode shows `subagent <description> [model]` with a dim, single-line preview of the prompt below it.
- Parallel mode shows `subagent parallel (N tasks)` with up to 3 numbered task previews (`1. <description> [model] <prompt preview>`), followed by `... +K more` when more tasks are queued.

### Collapsed card (default and live progress)

Each child renders one compact status line:

```text
✓ Write CLI proof · completed · turn 2 · in 2.2k · out 110 · $0.0046
… Run tests · $ pnpm -C packages/pi test · turn 1 · in 1.4k · out 64 · $0.0012
✗ Audit core · aborted
Total: $0.0058 · in 3.6k (cached 500) · out 174 · 3 turns · 2.4s
(ctrl+o to expand)
```

- `✓` (success green): `completed`.
- `…` (warning yellow): `pending` or `running`, with live activity such as `turn N`, the latest bash command (`$ <description>`), `exit <code>`, or context-edit events.
- `✗` (error red): `error`, `aborted`, `max_turns`, `max_cost`, `max_duration`, `refusal`, or `bypassed_policy`.
- Per-child token and cost stats are parsed from the child's latest `[harness]` meter line.
- The dim `Total: $X.XXXX · in … (cached …) · out … · N turns · Xs` footer aggregates `details.usage`, and sums live meter lines while children are still running.

### Expanded card

Press `Ctrl+O` (or your configured `app.tools.expand` keybinding) or click the tool card to expand it:

- Single mode shows the child header with model and `[state]`, `─── Task ───` with the full task prompt, `─── Output ───` with the handoff rendered as Markdown (or error status and transcript path in red on failure), and the full `[harness]` meter line.
- Parallel mode shows an overall progress line (`✓ parallel 2/2 tasks` or `… parallel 1/2 done, 1 running, 0 pending`), then a `─── <glyph> <description> (<model>) [state]` section per child with its full `Task:` prompt, Markdown handoff, and `[harness]` meter line.

When `details` is missing or invalid (for example, older saved sessions), the card falls back to plain text output.

## Tool parameters

The tool name defaults to `subagent`. Call it in single mode or parallel mode.

Single mode takes one task.

```json
{
  "description": "Fix the failing core test",
  "prompt": "Run pnpm -C packages/core test, fix the failure, and report the files you changed.",
  "name": "core-fixer",
  "cwd": "packages/core",
  "model": "anthropic/claude-opus-5-5",
  "thinking": "high",
  "maxDurationS": 600,
  "isolation": "worktree"
}
```

Parallel mode takes 1 to 8 tasks in `tasks`. At most 4 children run at once.

```json
{
  "cwd": "packages",
  "model": "openai/gpt-6-astra",
  "isolation": "worktree",
  "maxDurationS": 900,
  "tasks": [
    { "description": "Audit core", "prompt": "Review packages/core for bugs and report findings." },
    { "description": "Audit pi", "prompt": "Review packages/pi for bugs and report findings.", "cwd": "pi" }
  ]
}
```

Top-level `cwd`, `model`, `thinking`, `maxDurationS`, and `isolation` in parallel mode act as defaults for tasks that omit them. A task-level value overrides the top-level value.

- `description` (string): Short human-readable summary. Required in single mode.
- `prompt` (string): Complete task instructions. Mutually exclusive with `tasks`.
- `tasks` (array): 1 to 8 task objects. Mutually exclusive with `prompt`.
- `name` (string, optional): Label shown in progress updates and parallel result headers.
- `cwd` (string, optional): Working directory for the child and its bash commands. Defaults to the session working directory.
- `model` (string, optional): Bare model id or `provider/id`, optionally followed by `:<thinking>`. Defaults to the parent session model.
- `thinking` (string, optional): One of `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`. Defaults to the parent session thinking level.
- `maxDurationS` (integer, optional, alias `max_duration_s`): Maximum wall-clock seconds for the child run (`1` to `86400`). Bash `timeout_s` is clamped to the remaining budget and the child stops with `max_duration` when the budget is exhausted. Can also be set for all children via `createSubzeroExtension({ maxDurationS })`.
- `isolation` (string, optional): `"shared"` (default) or `"worktree"`. In `"worktree"` mode the child runs in a detached git worktree under its session directory. Dirty worktrees are preserved and the handoff includes `Worktree: <path>`, `Patch: <sessionDir>/changes.patch`, and `Changed files: ...` so the parent agent can inspect the worktree or `git apply` the patch without parallel workers overwriting each other. Clean worktrees are removed automatically.

## Scheduling policy

By default `@subzero/pi` uses `{ mode: "auto" }`. Frontier models and unrecognized model IDs run normally; known lower-tier models are skipped with `bypassed_policy` and the handoff explains how to opt in. Configure `policy: { mode: "always" }` (or `policy: { mode: "never" }`) in `createSubzeroExtension`, or set `SUBZERO_POLICY=always|never|auto` in the environment. An explicit `options.policy` takes precedence over `SUBZERO_POLICY`.

## Change the tool name

If another loaded extension already registers `subagent`, `@subzero/pi` registers its tool as `freehand_subagent` instead. You can also pick a name explicitly in any of these ways.

1. Pass `toolName` to `createSubzeroExtension({ toolName: "my_subagent" })`.
2. Start Pi with `--subzero-tool-name my_subagent`.
3. Set `SUBZERO_PI_TOOL_NAME=my_subagent` in the environment.

An explicit name is used as given, even if it matches another tool.

## Why `callModel` uses `ModelRegistry.streamSimple`

`runSubzero` in `@subzero/core` owns the FreeHand loop. It writes `transcript.json`, checks it for edits before each turn and after each bash call, rolls back to `transcript.last_good.json` when the provider rejects an edit with HTTP 400, executes bash with the model-supplied `timeout_s`, and appends the `[harness]` meter line to the model context.

`AgentSession.prompt()` runs Pi's own multi-turn agent loop. If `@subzero/pi` handed the task to `session.prompt()`, Pi would execute tool calls and auto-compaction inside `AgentSession` without returning control to `runSubzero`. Forcing `AgentSession` to stop after one model turn would require rebuilding session entries every turn and aborting the run at each tool call.

Instead, `callModel` calls `ctx.modelRegistry.streamSimple()` once per turn. `ModelRegistry` wraps `ModelRuntime`, which is the exact streaming layer `createAgentSession` uses internally. This gives the child the following behavior.

- Pi resolves models and credentials from `~/.pi/agent/auth.json`, OAuth, `models.json`, and extension-registered providers.
- The request carries the exact Subzero system prompt, which matches forcing `systemPrompt` in `before_agent_start`.
- The request declares only the `bash` tool with `command`, `timeout_s`, and `description`, which matches restricting active tools to `bash`.
- No compaction runs below `AgentSession`, which matches returning `{ cancel: true }` from `session_before_compact`.
- Each response returns Pi's real `AssistantMessage.usage`, including `input`, `output`, `cacheRead`, `cacheWrite`, and `cost.total`.

This avoids spawning a second `pi` process per turn or writing temporary bridge extension files.

## Bash execution and isolation

- Each bash call spawns Pi's configured shell (`getShellConfig()`) in the child's `cwd`.
- On timeout or abort, the executor kills the whole process group. On macOS it sends `SIGSTOP` before `SIGKILL` so a dying shell cannot start the next command in a list.
- After the shell exits, the executor waits up to 100 ms of stdio idle time so detached grandchildren that inherited pipes do not hang the tool call.
- Output is capped at 4 MiB in memory, stripped of ANSI control sequences, and truncated by `@subzero/core` with full output saved under the child's `log/outputs/` directory.
- Secret environment variables (`*_KEY`, `*_SECRET`, `*_TOKEN`, `*_PASSWORD`, `*_CREDENTIAL`, `*_AUTH`, `DATABASE_URL`, `REDIS_URL`, `AMQP_URL`, `MONGODB_URI`, `PGPASSWORD`) are scrubbed from child bash processes by default. Set `SUBZERO_BASH_INHERIT_SECRETS=1` (or pass `allowSecrets: true` to `createPiBashExecutor`) to opt in to passing secrets through.
- Each child gets a UUID directory at `~/.pi/agent/subzero/sessions/<childId>/`. Parallel children never share a `transcript.json`. Session directories older than 7 days are pruned automatically at the start of each `subagent` call.

## Usage and cost reporting

Pi's `usage` maps to `@subzero/core`'s `TokenUsage` as follows.

| Pi `usage` | Subzero `TokenUsage` |
|---|---|
| `input` | `inputTokens` |
| `cacheRead` | `cachedInputTokens` |
| `cacheWrite` | `cacheWriteTokens` |
| `output` | `outputTokens` |
| `cost.total` | `costUsd` |

The single-task tool result returns the child's handoff text followed by its final `[harness]` meter line. Parallel mode returns one section per child in input order. Structured usage and per-child status are also returned in `details`, and attached to Pi's `tool_result` usage.

## Development

`pnpm -C packages/pi test` runs unit tests against real `@earendil-works/pi-tui` components and an end-to-end test that spawns the real `pi` CLI (`/opt/homebrew/bin/pi`, or `$SUBZERO_PI_BIN`) against a local mock OpenAI-compatible HTTP server. Set `SUBZERO_PI_BIN=/path/to/pi` to test another Pi installation.

```bash
pnpm install
pnpm -C packages/core build
pnpm -C packages/pi typecheck
pnpm -C packages/pi build
pnpm -C packages/pi test
```
