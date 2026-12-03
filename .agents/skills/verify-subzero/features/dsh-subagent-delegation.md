# DeepSeek Harness subagent delegation

A DeepSeek Harness user asks the main agent to delegate a self-contained task to `subagent_freehand`. The child runs a minimal FreeHand-style loop with one sandboxed `bash` tool, edits an isolated transcript, receives a per-turn meter, and returns a handoff summary to the parent.

## Sub-features

- `dsh-register` exposes `subagent_freehand` through the bundle patch.
- `dsh-execute` runs the child's bash command through DSH's shell executor in the task workspace.
- `dsh-meter` appends a `[harness]` usage line after the child's turn.
- `dsh-isolate` writes `transcript.json` under `os.tmpdir()/subzero-dsh/<childId>/`, outside the workspace.

## How to get to it (user POV)

- Install `packages/dsh` in DeepSeek Harness, start a new session, and ask the agent to use `subagent_freehand`.
- Run `dsh --profile headless --patch <patch.yml> --json "<task>"` in a terminal with the `subzero` bundle rows inserted.

## Driving it with dsh CLI

Preconditions:

- `pnpm -r build` has completed and `packages/dsh/dist/index.js` exists.
- `dsh` is on `PATH`.

- **Run delegation.** Execute `node scripts/verify-dsh-e2e.mjs`. Exit code is `0` and stdout prints a JSON object with `"ok": true`.
- **Inspect proof.** Read `childTools`, `meterLine`, `childTranscript`, and `helloFile` from the JSON output. `childTools` is `["bash"]`, `meterLine` starts with `[harness] turn 1`, and `childTranscript` is outside the temporary workspace.

## Gotchas

- Existing interactive DSH sessions keep the plugin revision they started with. Verify in a new session or a fresh `dsh headless` process.
- Do not run `dsh --profile desktop` from the CLI. The Desktop profile is managed exclusively by the Electron app.
