# @subzero/core

Zero-host-dependency FreeHand subagent loop, working-memory store, concurrency primitives, Git worktree isolation, and capability policy in TypeScript.

## Exported modules

- `loop`: `runSubzero(options)` minimal single-tool (`bash`) execution loop with `maxTurns`, `maxCostUsd`, and `maxDurationS` enforcement, middle output truncation, and per-call `transcript.json` sync.
- `transcript`: `FileTranscriptStore` with SHA-256 edit detection, `validateTranscriptPairs`, `repairToolPairs`, HTTP 400 rollback (`transcript.last_good.json`), and `pruneStaleSessions` (7-day TTL).
- `concurrency`: `createSemaphore` (abort-aware FIFO semaphore) and `mapWithConcurrencyLimit`.
- `worktree`: `createIsolatedWorkspace` (`"shared"` or `"worktree"` mode with detached `git worktree`, `changes.patch` export, and automatic cleanup of clean worktrees).
- `policy`: `decidePolicy`, `matchModelTier`, and `matchesModelPattern` (`auto`, `always`, `never`).
- `meter`: `formatMeter`, `computeCostUsd`, and token estimation helpers.
- `env`: `scrubSecretEnv` and `isTruthyFlag`.
- `prompt`: `SUBZERO_SYSTEM_PROMPT`, `renderSystemPrompt`, and `BASH_TOOL_SCHEMA`.

## Development

```bash
pnpm -C packages/core build
pnpm -C packages/core typecheck
pnpm -C packages/core test
```
