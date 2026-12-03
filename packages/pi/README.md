# @subzero/pi

`@subzero/pi` is a native Pi extension that adds a FreeHand-style subagent tool powered by `@subzero/core`.

Each child runs a minimal loop with one tool, `bash(command, timeout_s, description)`. The child can edit its own `transcript.json` to trim context. After each turn, the loop appends a `[harness]` meter line with context size, token counts, dollar cost, and elapsed time. The child has no interactive user and returns one final handoff message.

## Install

Build the package, then load it in Pi as a local package or extension.

```bash
pnpm install
pnpm -C packages/pi build
pi -e ./packages/pi
```

To install from npm, run `pi install npm:@subzero/pi`. The `pi.extensions` manifest in `package.json` points to `./dist/index.js`.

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
  "thinking": "high"
}
```

Parallel mode takes 1 to 8 tasks in `tasks`. At most 4 children run at once.

```json
{
  "cwd": "packages",
  "model": "openai/gpt-6-astra",
  "tasks": [
    { "description": "Audit core", "prompt": "Review packages/core for bugs and report findings." },
    { "description": "Audit pi", "prompt": "Review packages/pi for bugs and report findings.", "cwd": "pi" }
  ]
}
```

Top-level `cwd`, `model`, and `thinking` in parallel mode act as defaults for tasks that omit them. A task-level value overrides the top-level value.

- `description` (string): Short human-readable summary. Required in single mode.
- `prompt` (string): Complete task instructions. Mutually exclusive with `tasks`.
- `tasks` (array): 1 to 8 task objects. Mutually exclusive with `prompt`.
- `name` (string, optional): Label shown in progress updates and parallel result headers.
- `cwd` (string, optional): Working directory for the child and its bash commands. Defaults to the session working directory.
- `model` (string, optional): Bare model id or `provider/id`, optionally followed by `:<thinking>`. Defaults to the parent session model.
- `thinking` (string, optional): One of `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`. Defaults to the parent session thinking level.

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
- Each child gets a UUID directory at `~/.pi/agent/subzero/sessions/<childId>/`. Parallel children never share a `transcript.json`.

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

```bash
pnpm install
pnpm -C packages/pi typecheck
pnpm -C packages/pi build
pnpm -C packages/pi test
```
