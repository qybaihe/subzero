---
name: verify-subzero
description: Verify Subzero's FreeHand-style subagent delegation through the real DeepSeek Harness CLI, Codex CLI sandbox, and standalone MCP stdio server. Use before finishing any change to Subzero packages, manifests, prompts, or delegation behavior.
---

# Verify Subzero

Subzero is a plugin monorepo, not a standalone web app. Users touch it through host CLIs (`dsh`, `codex`, `pi`, `kimi`) that call Subzero's delegation tools. Verification drives the real host binaries against a local mock LLM server so runs are deterministic, need no API keys, and never touch the user's live sessions.

## Launch

1. Build every package once from the repo root.

   ```sh
   pnpm install --frozen-lockfile
   pnpm -r build
   ```

2. Start each drive through its feature recipe. Every run creates its own temporary `DSH_HOME` or `CODEX_HOME`, workspace directory, and ephemeral local mock LLM port. There is no long-lived server to keep running.

## Doctor

Run this read-only check before driving a feature. It confirms the built artifacts exist, the `dsh` CLI is available, and all package tests pass.

```sh
pnpm -r typecheck && pnpm -r test
```

## Drive

Read `features/README.md`, then follow the matching feature file:

- `dsh-subagent-delegation`: `node scripts/verify-dsh-e2e.mjs`
- `pi-kimi-tui-delegation`: `node scripts/verify-tui-e2e.mjs`
- `codex-sandbox-delegation`: `pnpm -C packages/codex test`
- `mcp-stdio-delegation`: `pnpm -C packages/mcp test && pnpm -C packages/kimi test`

## Evidence

Save command output and the JSON proof object to `/tmp/subzero-verify/<feature>.txt`. A passing proof must show all of the following:

- The parent agent invoked the Subzero delegation tool.
- The child model request carried only the single `bash` tool.
- The child bash command produced the expected file side effect in the temporary workspace.
- The child received a `[harness]` meter line.
- A per-child `transcript.json` was written outside the workspace.
- The parent run completed with exit code `0`.

## Cleanup

Each helper removes its temporary `DSH_HOME`, `CODEX_HOME`, and workspace directories and closes its mock HTTP server in `finally` blocks. Keep `/tmp/subzero-verify/` artifacts after teardown. Never kill processes by name.

## Helpers

- `scripts/verify-dsh-e2e.mjs`: drives the real `dsh --profile headless` binary end to end and prints a JSON proof object on stdout.
- `scripts/verify-tui-e2e.mjs`: drives the real interactive `pi` and `kimi` TUIs in a pseudo-terminal (PTY), captures rendered screens to `/tmp/subzero-verify/pi-tui.plain.txt` and `/tmp/subzero-verify/kimi-tui.plain.txt`, and verifies native subagent cards and workspace side effects. Set `SUBZERO_PTY_PYTHON` if no standalone `python3` is on `PATH`.
