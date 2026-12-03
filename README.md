# Subzero

FreeHand-style minimal subagents for DeepSeek Harness, Pi, Kimi Code, and OpenAI Codex.

[简体中文](./README.zh-CN.md)

Subzero keeps your main agent's interactive tools and approval flow intact. When the main agent delegates a well-defined task, Subzero runs the child on a shared minimal TypeScript engine (`@subzero/core`).

## Why subagents

Microsoft Research's [FreeHand paper](https://arxiv.org/abs/2612.02442) shows that prescriptive prompts, large tool suites, fixed timeouts, and threshold compaction hurt frontier models on autonomous tasks. The same paper shows that heavy prompts make models stop and ask the user for input even when they can solve the problem alone.

A main agent needs human interaction to clarify ambiguous goals and approve sensitive actions. A subagent receives a self-contained task brief and runs unattended. Subzero applies FreeHand's design only to that subagent layer.

## What every Subzero child gets

- **A ~200-word descriptive system prompt.** No workflow checklist, no coding rules, and no runtime reminders.
- **One tool: `bash(command, timeout_s, description)`.** The model sets `timeout_s` from 1 to 86,400 seconds (default 120).
- **An editable `transcript.json`.** The model prunes or reorganizes its own history with bash, and can attach base64 images to inspect them on the next turn. Invalid JSON or broken tool-call pairs are rejected locally. If the model API rejects an edit with HTTP 400, Subzero restores the last accepted transcript.
- **A per-turn `[harness]` meter.** Each turn reports context size, cumulative input and cached tokens, output tokens, cost when pricing is known, and elapsed time.
- **Model capability routing.** The default `auto` policy runs frontier models on the Subzero loop. Lower-tier models (such as `gpt-6-sol`, `claude-sonnet-5-5`, and `deepseek-v4.1-flash`) follow the paper's crutch-to-cage finding and stay on the host's native subagent or return a policy bypass notice.
- **Isolated session directories.** Every child writes its transcript and spilled tool outputs outside your repository, so parallel children never overwrite each other or dirty `git status`.

## Packages

| Package | Host | Integration |
| --- | --- | --- |
| [`@subzero/core`](./packages/core) | All hosts | Shared FreeHand loop, transcript validation and rollback, meter, and model policy |
| [`@subzero/dsh`](./packages/dsh) | DeepSeek Harness | Cordis bundle registering a `subzero` `SubagentProvider` and the `subagent_freehand` tool, using DSH's native LLM routes and shell sandbox |
| [`@subzero/pi`](./packages/pi) | Pi (`earendil-works/pi`) | Native extension registering a `subagent` tool with single and parallel delegation, plus native `pi-tui` collapsed and expanded subagent cards with live meter and cost totals |
| [`@subzero/mcp`](./packages/mcp) | Any MCP host | Stdio MCP server exposing `delegate` over OpenAI Chat, OpenAI Responses, or Anthropic Messages |
| [`@subzero/kimi`](./packages/kimi) | Kimi Code (`MoonshotAI/kimi-code`) | `kimi.plugin.json` with a `freehand` skill and agent profile, a `PreToolUse` hook that reroutes `Agent` and `AgentSwarm` calls to `@subzero/core`, and an atomic native installer |
| [`@subzero/codex`](./packages/codex) | OpenAI Codex | `.codex-plugin/plugin.json` bundling `@subzero/mcp`, running bash inside `codex sandbox --permission-profile :workspace`, with automatic session `workdir` detection via a `SessionStart` hook |

## Quick start

1. Clone the repository and build all packages.

   ```bash
   git clone https://github.com/qybaihe/subzero.git
   cd subzero
   pnpm install
   pnpm -r build
   ```

2. Install the package for your host.

   - **DeepSeek Harness:** Open **Plugins → Add plugin**, select `./packages/dsh`, and install. Ask the main agent to use `subagent_freehand`, or switch the `standard` preset's `tool-subagent` row to `provider: subzero` as described in [`packages/dsh/README.md`](./packages/dsh/README.md).
   - **Pi:** Run `pi install /absolute/path/to/subzero/packages/pi`. The `subagent` tool renders native subagent cards in the Pi TUI (press `Ctrl+O` to expand task, output, and `[harness]` meter). See [`packages/pi/README.md`](./packages/pi/README.md).
   - **Kimi Code:** Run `node packages/kimi/scripts/install.mjs --route-agent` and restart Kimi Code (or run `/reload`). Built-in `Agent` and `AgentSwarm` calls are rerouted to `mcp__subzero__delegate` on `@subzero/core`. Set `SUBZERO_API_KEY` or a provider API key in your environment. See [`packages/kimi/README.md`](./packages/kimi/README.md).
   - **OpenAI Codex:** Register `packages/codex` through a local Codex marketplace and run `codex plugin add`, then approve Subzero's `SessionStart` hook in `/hooks`. The hook records your project directory automatically so `delegate` resolves `workdir` without manual input. See [`packages/codex/README.md`](./packages/codex/README.md).

## Security boundaries

Subzero puts no safety rules in the subagent prompt. The host enforces execution boundaries:

- DeepSeek Harness runs child commands through `ctx.shell` with the parent session's `sandboxPolicy`.
- Codex runs child commands through `codex sandbox --permission-profile :workspace` and strips secret-named environment variables.
- Pi and the standalone MCP server run commands as the current OS user. Run them in a container or restricted worktree for untrusted repositories.

User-level plugin configuration is the default trust boundary. Review project-level `.pi/`, `.kimi-code/`, and `.codex/` files in unfamiliar repositories before trusting them.

## Verification

Run the full monorepo check.

```bash
pnpm -r typecheck
pnpm -r build
pnpm -r test
```

Run the DeepSeek Harness headless check and the interactive Pi and Kimi Code TUI checks (driven through a real pseudo-terminal) against a local mock LLM server.

```bash
node scripts/verify-dsh-e2e.mjs
node scripts/verify-tui-e2e.mjs
```

Research notes on FreeHand, DeepSeek Harness, Pi, Kimi Code, and Codex live in [`research/`](./research).

## Credits and license

Subzero's design adapts Microsoft Research's *Freehand: The Bitter Lesson Comes to Agent Harnesses* ([arXiv:2612.02442](https://arxiv.org/abs/2612.02442), [`microsoft/FreeHand`](https://github.com/microsoft/FreeHand), MIT). Subzero is an independent TypeScript implementation for subagent delegation.

Licensed under the [MIT License](./LICENSE).
