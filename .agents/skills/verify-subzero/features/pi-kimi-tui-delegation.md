# Pi and Kimi Code interactive TUI delegation

A user opens the interactive `pi` or `kimi` terminal UI and asks the main agent to delegate a task. Pi renders native Subzero subagent cards with live progress, token and cost totals, and an expanded detail view. Kimi Code loads the Subzero plugin, reroutes built-in `Agent` calls to `mcp__subzero__delegate`, and completes the task through `@subzero/core`.

## Sub-features

- `pi-tui-card` renders `renderCall` and collapsed `renderResult` with status glyph, turn count, and `Total:` cost footer.
- `pi-tui-expand` expands the card on `Ctrl+O` to show task, output, and the `[harness]` meter line.
- `kimi-tui-reroute` intercepts `Agent` via `PreToolUse` (`permissionDecision: "deny"`) and routes the parent to `mcp__subzero__delegate`.
- `tui-side-effect` writes the requested file in the session workspace.

## How to get to it (user POV)

- Run `pi` in a terminal after `pi install /absolute/path/to/subzero/packages/pi`.
- Run `kimi` in a terminal after `node packages/kimi/scripts/install.mjs --route-agent` and trusting the workspace folder.

## Driving it with PTY harness

Preconditions:

- `pnpm -r build` has completed.
- `pi` and `kimi` are on `PATH`.
- A standalone `python3` is available (set `SUBZERO_PTY_PYTHON` if needed).

- **Run both TUIs.** Execute `node scripts/verify-tui-e2e.mjs`. Exit code is `0` and stdout prints `"ok": true`, `pi.nativeCardRendered: true`, and `kimi.agentReroutedToCore: true`.
- **Inspect screens.** Read `/tmp/subzero-verify/pi-tui.plain.txt` and `/tmp/subzero-verify/kimi-tui.plain.txt`. The Pi capture shows `✓ Write TUI proof`, `Total: $`, and `Tool output: expanded`. The Kimi capture shows `MCP server "subzero" connected · 1 tool (stdio)`, `subzero: delegate`, and `KIMI_TUI_DONE`.

## Gotchas

- Wait for the TUI's initial frame before typing. Sending keystrokes before the TUI switches to the alternate screen can flush input.
- Kimi Code shows a `Trust this folder?` prompt on first run in a new directory. Confirm `Trust and continue` before submitting a prompt.
- Do not use Apple's `/usr/bin/python3` shim when the Xcode license has not been accepted; use a standalone Python 3 build.
