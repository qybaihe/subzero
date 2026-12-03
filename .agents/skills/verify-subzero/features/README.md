# Subzero verification map

This directory is the maintained source for verifying Subzero's user-facing delegation behavior across host CLIs.

## Baseline preconditions

- Run `pnpm install --frozen-lockfile` and `pnpm -r build` from the repository root.
- Put `dsh` on `PATH` for DeepSeek Harness runs.
- Put `codex` on `PATH` (or set `SUBZERO_CODEX_BIN`) for Codex sandbox runs.
- Never point verification at the user's live `~/.dsh` or `~/.codex` profiles.

## Proof and skip reporting

- CLI proof includes the command, exit code, and the resulting workspace file or transcript path.
- If a host binary is missing, report that host's live CLI run as unverified rather than substituting a unit test.

## Features

- [DeepSeek Harness subagent delegation](./dsh-subagent-delegation.md) covers parent delegation to `subagent_freehand`, single-tool child execution, meter injection, and isolated transcript persistence.
- [Pi and Kimi Code interactive TUI delegation](./pi-kimi-tui-delegation.md) covers real PTY-driven interactive TUI sessions, Pi native subagent cards (collapsed and expanded), and Kimi `Agent` rerouting to `mcp__subzero__delegate`.
- [Codex sandboxed delegation](./codex-sandbox-delegation.md) covers plugin registration, `codex sandbox` confinement, timeout kill, HTTP 400 rollback, and workdir boundary enforcement.
- [Standalone MCP and Kimi delegation](./mcp-stdio-delegation.md) covers MCP stdio `delegate`, Kimi plugin manifest wiring, and packed-plugin standalone startup.
