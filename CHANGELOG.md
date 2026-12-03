# Changelog

All notable changes to Subzero are documented in this file.

## [Unreleased]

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
