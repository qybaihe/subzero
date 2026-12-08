# @subzero/mcp

Standalone stdio MCP server exposing Subzero's FreeHand subagent loop as the `delegate` tool. Powers `@subzero/kimi`, `@subzero/codex`, and any MCP-compatible coding client.

## Features

- **Single and parallel batch delegation**: pass `task` for one subagent or `tasks` (1 to 8 items) for parallel execution bounded by a server-level concurrency semaphore (`SUBZERO_MAX_CONCURRENCY`, default `4`).
- **Git worktree isolation**: pass `isolation: "worktree"` to run each child inside a detached Git worktree. Clean worktrees are removed on exit; dirty worktrees export a binary-safe `changes.patch` and report `worktree_changed_files`.
- **Resilient provider HTTP + SSE**: supports OpenAI Responses (`/responses`), OpenAI Chat Completions (`/chat/completions`), and Anthropic Messages (`/messages`) with exponential backoff retries (`SUBZERO_MAX_RETRIES`, default `2`), `Retry-After` handling, and SSE idle-chunk timeouts (`SUBZERO_STREAM_IDLE_TIMEOUT_MS`, default `300000`).
- **Live MCP progress**: emits `notifications/progress` on `turn_start`, `tool_start`, and `[harness]` `meter` events when the client supplies `_meta.progressToken`.
- **Hard budgets and hygiene**: enforces `max_turns`, `max_cost_usd`, and `max_duration_s`, scrubs secret env vars from child shells by default, and prunes stale session directories older than 7 days.

## Environment variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `SUBZERO_PROVIDER` | Auto-inferred | `openai-responses`, `openai-chat`, or `anthropic` |
| `SUBZERO_MODEL` | Frontier default | Default model ID (`gpt-6-astra` or `claude-opus-4-6`) |
| `SUBZERO_API_BASE` | Provider default | Custom API base URL |
| `SUBZERO_API_KEY` | Provider key vars | API key (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `DEEPSEEK_API_KEY`, `MOONSHOT_API_KEY`) |
| `SUBZERO_POLICY` | `auto` | `auto`, `always`, or `never` |
| `SUBZERO_MAX_CONCURRENCY` | `4` | Max concurrent child runs (`1` to `32`) |
| `SUBZERO_MAX_RETRIES` | `2` | Retries on transient `408`/`429`/`5xx` and network errors (`0` to `10`) |
| `SUBZERO_STREAM_IDLE_TIMEOUT_MS` | `300000` | Max idle milliseconds between SSE stream chunks |
| `SUBZERO_BASH_INHERIT_SECRETS` | `0` | Set `1` to inherit secret env vars in child bash |

## Development

```bash
pnpm -C packages/mcp build
pnpm -C packages/mcp typecheck
pnpm -C packages/mcp test
```
