# Changelog

All notable changes to Subzero are documented in this file.

## [Unreleased]

## [0.2.0] - 2026-12-08

### Added

- **Detached Git worktree isolation (`isolation: "worktree"`)** across `@subzero/core`, `@subzero/pi`, `@subzero/mcp`, `@subzero/kimi`, and `@subzero/codex`: parallel subagents run in isolated worktrees, automatically clean up unmodified checkouts, and export binary-safe unified patches (`changes.patch`) plus changed file lists when modified.
- **Unified concurrency semaphore and MCP batch delegation**: `@subzero/core` exports abort-aware FIFO `createSemaphore` and `mapWithConcurrencyLimit`; `@subzero/mcp` adds parallel `tasks` batches (1 to 8 tasks) bounded by `SUBZERO_MAX_CONCURRENCY` (default `4`).
- **Resilient provider HTTP retries and SSE stream idle timeouts** in `@subzero/mcp`: exponential backoff on transient `408`/`429`/`5xx` and network errors (`SUBZERO_MAX_RETRIES`, `Retry-After` support) without delaying HTTP `400` transcript rollbacks, plus configurable SSE chunk idle timeouts (`SUBZERO_STREAM_IDLE_TIMEOUT_MS`, default `300000`).
- **Live MCP progress notifications and wall-clock budgets**: `@subzero/mcp` emits `notifications/progress` on turn start, bash start, and `[harness]` meter updates when `_meta.progressToken` is supplied; all hosts support hard wall-clock caps (`maxDurationS` / `max_duration_s`) and clamp per-call `timeout_s` to the remaining budget.
- **Multi-call `transcript.json` synchronization and 7-day session TTL GC**: `@subzero/core` syncs mid-turn transcript edits across multiple `bash` calls in a single turn and prunes stale session directories older than 7 days (`pruneStaleSessions`).

### Fixed

- **Cross-host `auto` capability routing alignment**: `@subzero/mcp` now defaults to frontier models (`gpt-6-astra` / `claude-opus-4-6`) instead of `claude-sonnet-4-5` and marks standalone `bypassed_policy` outcomes as actionable errors; `@subzero/kimi`'s `PreToolUse` hook now matches `:` / `_` model boundaries and passes known lower-tier models straight to native `Agent`; `@subzero/pi` honors `SUBZERO_POLICY` and defaults to `auto`.
- **Child shell secret scrubbing in `@subzero/pi`**: child bash processes now scrub `*_KEY`, `*_TOKEN`, `*_SECRET`, and `DATABASE_URL` environment variables by default (`SUBZERO_BASH_INHERIT_SECRETS=1` overrides), matching `@subzero/mcp` and `@subzero/codex`.

### Documentation

- Rewrote `README.md` and `docs/readme/README_zh.md` with literal mechanics, a 5-host capability matrix, configuration reference, Codex API-key prerequisites, and median (`p50`) + uncached-input benchmark breakdowns; added `packages/core/README.md` and `packages/mcp/README.md`.

## [0.1.0] - 2026-12-04

### Added

- `scripts/install.sh` and `scripts/pack-release.mjs`: standalone GitHub Release tarballs (`subzero-dsh.tgz`, `subzero-pi.tgz`, `subzero-mcp.tgz`, `subzero-kimi.tgz`, `subzero-codex.tgz`) with bundled workspace dependencies and one-line install commands for every host.
- Top hero banner artwork and 22 localized READMEs (`docs/readme/`) matching the English quick-start, launch instructions, and benchmark tables.

- `bench/`: controlled, metered comparison suite running native `spawn` versus Subzero subagents inside real `dsh --profile headless` on Kimi K3.1 Pro (6 tasks, 3 alternating rounds, 36 real runs, deterministic verifiers, raw JSONL and Markdown summary).

### Documentation

- Rewrote the English and Simplified Chinese READMEs with a guided reading path, host coverage matrix, tiered evidence table, architecture diagram, project artwork, and measured Kimi K3.1 Pro benchmark results.

## [0.1.0] - 2026-12-03

### Added

- `@subzero/core`: shared TypeScript FreeHand-style subagent loop with a ~200-word descriptive prompt, a single self-timed `bash` tool, model-editable `transcript.json` with HTTP 400 rollback, per-turn `[harness]` meter, model capability policy, and secret environment scrubbing.
- `@subzero/dsh`: DeepSeek Harness Cordis bundle registering the `subzero` provider and `subagent_freehand` tool, inheriting `ctx.shell` sandboxing and falling back to `spawn` on lower-tier models.
- `@subzero/pi`: Pi extension with single and parallel delegation plus native `pi-tui` collapsed and expanded subagent cards.
- `@subzero/mcp`: shared stdio MCP server over the official MCP SDK with OpenAI Chat, OpenAI Responses, and Anthropic Messages adapters.
- `@subzero/kimi`: Kimi Code plugin with a `freehand` skill and profile, a `PreToolUse` hook rerouting `Agent` and `AgentSwarm` calls to `@subzero/core`, and a lock-serialized installer preserving user MCP settings and config symlinks.
- `@subzero/codex`: OpenAI Codex plugin running child bash commands inside `codex sandbox --permission-profile :workspace`, with per-session automatic `workdir` resolution isolated by Codex parent PID.
- End-to-end verification scripts for the real `dsh` headless CLI and interactive Pi and Kimi Code TUIs over a pseudo-terminal, plus GitHub Actions CI.
