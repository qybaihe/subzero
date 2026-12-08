# @subzero/dsh

FreeHand-style minimal subagent provider for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness), powered by [`@subzero/core`](../core).

## What it adds

Installing this bundle inserts two Host rows from `cordis.patch.yml`:

- `subzero` (`@subzero/dsh`): registers the `subzero` `SubagentProvider` on `ctx.subagents` inside `ctx.effect`, so unloading or hot-reloading the bundle unregisters the provider cleanly.
- `tool-subagent-subzero` (`@deepseek-ai/dsh-tool-subagent`): exposes the model-facing `subagent_freehand` tool (`provider: subzero`, `maxDepth: 'provider-managed'`, `modelSelection: true`).

The default `subagent` tool and `preset-standard` are **not** overridden: main-session interaction, follow-up messaging, and existing delegation behavior stay intact unless you opt in below.

## How a child run works

1. **Model route**: resolved from `request.agentOptions` (`provider`, `model`, `reasoningEffort`, `maxTokens`), falling back to the parent session's latest request header and creation options. Changing the route without an explicit effort clears the inherited effort so the new model uses its own default.
2. **Minimal loop**: `@subzero/core` runs the FreeHand loop with the exact Subzero system prompt and a single `bash(command, timeout_s, description)` tool.
3. **Model calls**: each turn calls `ctx.llm.prepareCall(...)` and streams through `prepared.stream(...)`. Transcript items are converted to DSH messages; base64 image parts are admitted once per child through `ctx.attachments.saveImage(...)`. Disjoint DSH usage (`inputTokens` + `cacheReadTokens` + `cacheWriteTokens`) is converted to Subzero's total-input accounting for accurate context and cost meters. Terminal stream errors become `ModelCallError` with their HTTP `status`, so a `400` after a model transcript edit rolls back to the last accepted transcript.
4. **Bash execution**: commands run through `ctx.shell.resolve(...)` and `ctx.shell.execute(...)` in the child's working directory with `timeoutMs = timeout_s * 1000`, the caller's `AbortSignal`, the parent session's resolved `ctx.sandboxPolicy` (so DSH's native sandbox is inherited), and the managed `DSH_*` environment (`DSH_HOME`, `DSH_SHELL`, `DSH_SESSION_ID`, `DSH_NODE_EXECUTABLE`, and profile facts).
5. **Isolated transcript**: each child stores `transcript.json`, `.state/transcript.last_good.json`, and spilled tool outputs under `os.tmpdir()/subzero-dsh/<childSessionId>` — never a shared workspace `.freehand/context.json`.
6. **Result delivery**: `SubagentResult.output` contains the final summary plus the last `[harness]` usage meter line. Stop reasons map to DSH's `SubagentStopReason` (`completed`, `aborted`, `refusal`, `error`, plus merge-extended `max_turns` and `max_cost`), with diagnostics capped at 4,096 UTF-8 bytes.
7. **Lower-tier fallback**: when `@subzero/core` returns `bypassed_policy` (for example, `deepseek-chat` or `claude-haiku` under the default `auto` policy), the provider delegates the same task to the built-in `spawn` provider via `ctx.subagents.startActivation({ provider: 'spawn', delivery: 'caller', ... })` and forwards its result, so lower-tier models still complete the task.

Because `subzero` is an external (one-shot) provider, its children do not accept `send_message` follow-ups.

## Configuration

The `subzero` row accepts these optional fields (validated by Zod):

| Field | Default | Description |
| --- | --- | --- |
| `providerName` | `'subzero'` | Registry name on `ctx.subagents`. |
| `fallbackProvider` | `'spawn'` | Provider used when `bypassed_policy` is returned. |
| `defaultTimeoutS` | `120` | Default bash timeout in seconds (1–86400). |
| `maxTurns` | `1000` | Maximum model turns per child. |
| `maxCostUsd` | unset | Maximum spend in USD before stopping (`max_cost`). |
| `maxDurationS` | unset | Maximum wall-clock seconds per child before stopping (`max_duration`, 1 to 86400). |
| `maxToolOutputChars` | `40000` | Inline bash output cap before middle truncation. |
| `meter` | `true` | Append the `[harness]` usage line after each turn. |
| `prices` | unset | Per-1M-token USD rates (`input`, `cachedInput`, `cacheWrite`, `output`). |
| `policy` | `{ mode: 'auto' }` | `'always'`, `'never'`, or `'auto'` with optional `allowedModels` / `deniedModels`. |

## Switching the default `subagent` tool to `subzero`

By default both `subagent` (built-in `spawn`) and `subagent_freehand` (`subzero`) are available. To make `subzero` back the default `subagent` tool in the `standard` preset:

1. Open **Settings → Agent presets → standard** in DeepSeek Harness.
2. Edit the `tool-subagent` (`@deepseek-ai/dsh-tool-subagent`) entry under the `delegation` group and set:
   ```yaml
   provider: subzero
   toolName: subagent
   maxDepth: 'provider-managed'
   modelSelection: true
   ```
3. Save the preset. Existing sessions keep their composition; new `standard` sessions delegate `subagent` to `subzero`.

If you manage presets as code instead of through the Web editor, restate `preset-standard` in your profile's `cordis.patch.yml` with `config.plugins` updated so the `tool-subagent` entry under `delegation` uses the same four fields (a patch replaces the targeted row's whole `config`). In non-preset Host compositions, restate the Host `tool-subagent` row (`- id: tool-subagent`, `name: '@deepseek-ai/dsh-tool-subagent'`) with that `config`.

To revert, restore `provider: spawn` (and remove `maxDepth: 'provider-managed'`) or disable the `subzero` bundle in Plugin Manager.

## Development

```sh
pnpm -C packages/core build
pnpm -C packages/dsh typecheck
pnpm -C packages/dsh build
pnpm -C packages/dsh test
```
