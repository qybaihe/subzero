<p align="center">
  <img src="docs/assets/logo.svg" alt="Subzero logo" width="72" />
</p>

# Subzero: Free-Hand Subagents for Coding Harnesses

Subzero is an open-source TypeScript plugin suite that upgrades subagent delegation in DeepSeek Harness, Pi, Kimi Code, and OpenAI Codex. Your main agent keeps its full interactive tools and approval flow. Unattended subagents switch to a minimal loop inspired by Microsoft Research's FreeHand paper: a ~200-word prompt, one self-timed `bash` tool, an editable context file, and a per-turn meter.

**94.4% pass rate (vs 83.3% native) · 83% fewer input tokens · 58% lower cost on Kimi K3.1 Pro.**

<sub>Measured across 36 real subagent runs (6 tasks × 3 rounds × 2 arms) in DeepSeek Harness. 4 hosts supported · 1 shared TypeScript core · 256 tests.</sub>

[![CI](https://img.shields.io/github/actions/workflow/status/qybaihe/subzero/ci.yml?branch=main&style=for-the-badge&label=CI)](https://github.com/qybaihe/subzero/actions/workflows/ci.yml)
[![Harnesses](https://img.shields.io/badge/Harnesses-DSH_·_Pi_·_Kimi_·_Codex-0ea5e9?style=for-the-badge)](#host-coverage-matrix)
[![Core](https://img.shields.io/badge/Core-TypeScript_%2F_@subzero%2Fcore-2563eb?style=for-the-badge&logo=typescript&logoColor=white)](packages/core)
[![MIT License](https://img.shields.io/badge/License-MIT-38bdf8?style=for-the-badge)](LICENSE)

<details>
<summary>Read this page in another language</summary>

**English** · [简体中文](docs/readme/README_zh.md)

</details>

> [!IMPORTANT]
> Subzero leaves decisions to the model inside delegated subagents. Subagents do not pause to ask you questions or request approvals. Use Subzero for well-scoped tasks on frontier models, and keep the host sandbox or a container around untrusted repositories.

## Decide if Subzero fits your workflow

Use Subzero when you run frontier models (such as GPT-6 Astra, Claude Opus 5.5, Gemini 4 Carbon, DeepSeek V4 Pro, or Kimi K3), your main agent delegates self-contained coding or research tasks, and you want unattended children to stop burning turns on workflow rituals, fixed timeouts, and bulky histories.

Do not use Subzero to replace your main interactive agent. Main agents need conversation, plan review, and permission prompts. On smaller or lower-tier models, the FreeHand paper shows that structured harness presets still outperform a minimal loop, so Subzero's default `auto` policy routes those models back to the host's native subagent.

<table>
<tr>
<td width="33%" valign="top">

### Without Subzero

Subagents inherit 10 to 34 tool schemas, multi-thousand-token behavioral prompts, fixed command timeouts, and threshold auto-compaction. A 30-second cutoff can turn one long computation into hundreds of polling calls.

</td>
<td width="33%" valign="top">

### With Subzero

The main agent hands off a clear task brief. The child gets one `bash(command, timeout_s, description)` tool, prunes its own `transcript.json` with shell commands, and sees exact context, token, and cost metrics after every turn.

</td>
<td width="33%" valign="top">

### Boundaries stay in the host

Subzero adds zero safety rules to the prompt. Execution boundaries come from the host sandbox (DSH `ctx.shell`, Codex Seatbelt/Landlock), scrubbed environment variables, and per-child isolated session directories.

</td>
</tr>
</table>

## Quick start

Subzero requires Node.js `>=22.19.0` and `pnpm`.

1. Clone the repository and build all packages.

```bash
git clone https://github.com/qybaihe/subzero.git
cd subzero
pnpm install
pnpm -r build
```

2. Install the adapter for your coding agent.

### DeepSeek Harness

Open **Plugins → Add plugin** in DeepSeek Harness, select `/absolute/path/to/subzero/packages/dsh`, and install. Start a new session so the new tool is loaded.

To make Subzero back the default `subagent` tool as well, set `provider: subzero` on the `tool-subagent` row in **Settings → Agent presets → standard**. See [`packages/dsh/README.md`](packages/dsh/README.md).

### Pi

```bash
pi install /absolute/path/to/subzero/packages/pi
```

Pi loads the `subagent` tool on startup. Press `Ctrl+O` in the Pi TUI to expand a child's task, output, and `[harness]` meter. See [`packages/pi/README.md`](packages/pi/README.md).

### Kimi Code

```bash
node /absolute/path/to/subzero/packages/kimi/scripts/install.mjs --route-agent
```

Restart Kimi Code or run `/reload`. Built-in `Agent` and `AgentSwarm` calls are rerouted to `mcp__subzero__delegate`, which runs `@subzero/core`. Set `SUBZERO_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `DEEPSEEK_API_KEY`, or `MOONSHOT_API_KEY` in your environment. See [`packages/kimi/README.md`](packages/kimi/README.md).

### OpenAI Codex

```bash
MARKET_DIR=$(mktemp -d)
mkdir -p "$MARKET_DIR/.agents/plugins" "$MARKET_DIR/plugins"
ln -s "$(pwd)/packages/codex" "$MARKET_DIR/plugins/subzero"
cat > "$MARKET_DIR/.agents/plugins/marketplace.json" <<'EOF'
{
  "name": "subzero-local",
  "plugins": [
    { "name": "subzero", "source": { "source": "local", "path": "./plugins/subzero" } }
  ]
}
EOF
codex plugin marketplace add "$MARKET_DIR" --json
codex plugin add subzero@subzero-local --json
```

Open `/hooks` in the Codex TUI and approve Subzero's `SessionStart` hook so `delegate` resolves your project directory automatically. See [`packages/codex/README.md`](packages/codex/README.md).

### Then ask your agent

```text
Delegate fixing the failing unit tests to a subagent. Give it the test command, the expected behavior, and ask for a handoff listing changed files and test output.
```

---

## How Subzero works

Microsoft Research's [FreeHand paper](https://arxiv.org/abs/2612.02442) frames traditional harness presets as decisions made before the model has seen the task. For weaker models those presets prevent mistakes. For frontier models they override better decisions made with live task evidence.

Subzero applies that principle only to the subagent layer, using one shared engine ([`@subzero/core`](packages/core)) across every host.

```mermaid
flowchart LR
  subgraph S1["1 · Main agent (interactive)"]
    A["User goal & approvals"] --> B["Host adapter\nDSH / Pi / Kimi / Codex"]
  end
  subgraph S2["2 · Subzero child loop (@subzero/core)"]
    B --> C["~200-word prompt\n+ single bash(command, timeout_s)"]
    C --> D["Host shell / sandbox\n(stdout, stderr, exit code)"]
    D --> E["Editable transcript.json\n(prune history or attach images)"]
    E --> F["[harness] meter\ncontext · cached tokens · cost · time"]
    F --> C
  end
  subgraph S3["3 · Handoff"]
    C --> G["Reply without tool call\nsummary + files + verification"]
    G --> H["Parent agent continues"]
  end
```

| Pillar | Mechanism | Why it matters for unattended subagents |
| :--- | :--- | :--- |
| **1. Descriptive prompt** | ~200 words describing only the loop, the `bash` tool, the context file, and the meter. No workflow checklist or tool-preference rules. | Avoids procedural busywork, false refusals, and halting to ask a non-existent user for input. |
| **2. Self-timed shell** | One `bash(command, timeout_s, description)` tool. The model chooses `timeout_s` from 1 to 86,400 seconds (default 120). | Long builds and simulations wait synchronously instead of polling hundreds of times against a fixed 30-second cap. |
| **3. Editable memory** | Each child owns an isolated `transcript.json` with an inline schema guide. Invalid JSON or broken tool-call pairs are rejected locally. HTTP 400 restores the pre-edit snapshot. | Long tasks shed bulky logs at subtask boundaries and cut cumulative input tokens without a threshold summarizer. |
| **4. Meter and policy** | Every turn appends `[harness] turn N \| context C \| total in I (cached K) out O \| $D \| M min elapsed`. The `auto` policy gates by model capability. | The model sees what its context costs and decides when to curate it. Lower-tier models stay on native subagents. |

<p align="center">
  <img src="docs/assets/subzero-overview.svg" alt="Parent interactive agent delegating to a Subzero minimal-loop child with a native Pi TUI card" width="1100" />
</p>

---

## Evidence and limits

Subzero separates published upstream research, live host verification on real binaries, and automated adversarial testing so each claim has a clear scope.

| Evidence tier | What was run | Result | Scope and limit |
| :--- | :--- | :--- | :--- |
| **1. Upstream FreeHand paper** ([arXiv:2612.02442](https://arxiv.org/abs/2612.02442)) | Microsoft Research's single-agent FreeHand loop across 5 benchmarks, 3 frontier model families, and 11 settings | Beat each model's first-party harness by **+5.1 pp** at **49% lower cost**. Beat DeepSeek Harness `0.2.2rc2` by **+5.8 pp** mean at **75% lower cost** ($3.23 vs $12.76). Beat Pi on mean score (63.2% vs 59.3%) at **28% lower cost** ($3.23 vs $4.49). | These are the paper's single-agent results, not a metered benchmark of Subzero subagents. On lower-tier models (GPT-6 Sol, Claude Sonnet 5.5, DeepSeek V4.1 Flash), first-party harnesses scored 5.1 to 6.7 pp higher. |
| **2. Metered subagent comparison** ([`bench/`](bench/README.md)) | **36 real `kth/kimi-k3.1-pro` (`high`) subagent runs** in `dsh --profile headless`: 6 coding/research tasks × 3 alternating rounds × 2 arms (`spawn` vs `subzero`), byte-identical prompts, deterministic verifiers | Subzero **17/18 (94.4%) passed vs 15/18 (83.3%) native**, with **83% lower mean input tokens** (21.1k vs 122.6k), **58% lower mean cost** ($0.0400 vs $0.0956), and **51% lower mean wall time** (86.6s vs 175.7s). Subzero used fewer tokens and cost less on all 6 tasks. | Measured on 1 model and 1 host (DSH) with 6 self-contained tasks (18 runs per arm). Input-token range: native 24.7k to 263.5k, Subzero 1.4k to 96.7k. |
| **3. Live host CLI and TUI verification** | Real `dsh` `0.2.2-rc.5`, `pi` `1.7.0`, `kimi` `2.8.1`, and `codex` `0.173.0` against local mock LLM endpoints (`scripts/verify-dsh-e2e.mjs`, `scripts/verify-tui-e2e.mjs`, package CLI suites) | End-to-end delegation, single-`bash` child loops, native Pi TUI cards (collapsed and `Ctrl+O` expanded), Kimi `Agent` rerouting to `@subzero/core`, Codex Seatbelt sandboxing, and per-session workdir isolation all passed. | Verifies wiring, UI rendering, sandbox enforcement, timeout/abort cleanup, and transcript rollback. Uses scripted mock responses, not paid production API traffic. |
| **4. Adversarial red-team and CI** | Multi-round executable `interrogate` reviews plus **256 Vitest tests** and GitHub Actions (`ubuntu-latest`) | Proved and fixed defects in HTTP 400 rollback, duplicate/truncated tool calls, `EPERM` process-group kills, detached stdio hangs, secret env leaks, ANSI/OSC injection, installer races, and concurrent Codex session isolation. Current tree: 0 open verified findings. | CI skips live Codex-binary tests when the `codex` binary is absent. Pi and Kimi interactive TUIs are verified by the local PTY harness. |

### Measured on Kimi K3.1 Pro (native `spawn` vs Subzero)

36 real subagent runs on `kth/kimi-k3.1-pro` (`reasoningEffort: high`) inside DeepSeek Harness `0.2.2-rc.5`. Every run received the exact same `prompt.md` and a fresh copy of the task project. Full raw data and methodology: [`bench/README.md`](bench/README.md) and [`bench/results/kimi-k3.1-pro-summary.md`](bench/results/kimi-k3.1-pro-summary.md).

| Metric (18 runs per arm) | Native `spawn` | Subzero | Change |
| :--- | ---: | ---: | ---: |
| **Verifier pass rate** | 15/18 (83.3%) | **17/18 (94.4%)** | +2 passed runs |
| **Mean total input tokens** (incl. cache) | 122,563 | **21,144** | **-83%** (median -85%) |
| **Mean output tokens** | 3,677 | **2,333** | **-37%** |
| **Mean cost per task** (list prices) | $0.0956 | **$0.0400** | **-58%** |
| **Mean child wall time** | 175.7s | **86.6s** | **-51%** (median 83.4s vs 62.8s) |
| **Mean child model calls** | 9.3 | **3.6** | **-61%** |

| Task | Native pass | Subzero pass | Native mean in-tok | Subzero mean in-tok | Native mean cost | Subzero mean cost |
| :--- | :---: | :---: | ---: | ---: | ---: | ---: |
| `expr-parser` | 3/3 | 3/3 | 98,717 | **19,958** | $0.0705 | **$0.0370** |
| `csv-normalizer` | 3/3 | 3/3 | 104,732 | **12,116** | $0.0845 | **$0.0365** |
| `async-worker` | 3/3 | 3/3 | 240,464 | **44,150** | $0.1861 | **$0.0852** |
| `ledger-report` | 0/3 | **2/3** | 82,845 | **17,486** | $0.0712 | **$0.0348** |
| `log-triage` | 3/3 | 3/3 | 179,142 | **30,690** | $0.1369 | **$0.0418** |
| `slow-report` | 3/3 | 3/3 | 29,476 | **2,461** | $0.0245 | **$0.0048** |

**What limits the numbers.** At `reasoningEffort: high`, each Kimi K3.1 Pro turn carries a multi-second reasoning pause. Native `spawn` averaged 9.3 turns per task using fine-grained `read`/`edit`/`bash` calls, re-sending the full system prompt and tool schemas plus accumulated file reads on every turn. Subzero averaged 3.6 turns by batching shell operations and pruning stale outputs. Cost fell 58% while input tokens fell 83% because cached input is billed at $0.20/1M versus $2.00/1M uncached, and output tokens ($10.00/1M) fell 37%. The four `ledger-report` failures occurred when the subagent's summary mentioned proration behavior that its `REPORT.md` file omitted; the frozen verifier was not changed after the run.

> **Honest bottom line:** On Kimi K3.1 Pro inside DeepSeek Harness, Subzero subagents solved more of these 6 tasks while using 83% fewer input tokens and 58% less money. This is still a 6-task, single-model, single-host study. Large monorepos, multi-hour horizons, and parallel fan-out across other hosts remain open for community benchmarks.

---

## Host coverage matrix

All adapters share `@subzero/core`. No adapter shells out to Python.

| Host | Package | Model-facing tool | UI experience | Execution boundary | Verified version |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **DeepSeek Harness** | [`@subzero/dsh`](packages/dsh) | `subagent_freehand` (optional `subagent`) | Native subagent tool result + final `[harness]` meter; bundle icon and detail page | `ctx.shell` inheriting parent `sandboxPolicy`; falls back to `spawn` on lower-tier models | `0.2.2-rc.5` |
| **Pi** | [`@subzero/pi`](packages/pi) | `subagent` (single & parallel, up to 8 tasks / 4 concurrent) | Native `pi-tui` cards with status glyph, live activity, `Total:` cost footer, and `Ctrl+O` expanded view | Pi model runtime + process-group managed shell | `1.7.0` |
| **Kimi Code** | [`@subzero/kimi`](packages/kimi) | `mcp__subzero__delegate` (`Agent` / `AgentSwarm` rerouted via `PreToolUse`) | Native MCP tool row (`subzero: delegate`) + `freehand` skill | Bundled stdio MCP server with scrubbed env | `2.8.1` |
| **OpenAI Codex** | [`@subzero/codex`](packages/codex) | `mcp__subzero__delegate` (auto `workdir` via `SessionStart`) | Native MCP tool call + `subzero:freehand` skill | `codex sandbox --permission-profile :workspace` (Seatbelt / Landlock) | `0.173.0` |
| **Any MCP client** | [`@subzero/mcp`](packages/mcp) | `delegate` | Plain-text handoff + status + `[harness]` meter | Process-group managed shell with scrubbed env | MCP SDK `1.32.2` |

---

## Configuration and security defaults

- **Model capability routing.** The default policy is `{ mode: "auto" }`. Frontier models run the Subzero loop. Lower-tier models return `bypassed_policy` (and in DeepSeek Harness automatically fall back to the built-in `spawn` provider). Override with `{ mode: "always" }`, `{ mode: "never" }`, or explicit `allowedModels` / `deniedModels` lists.
- **Isolated transcripts.** Every child writes `transcript.json`, rollback snapshots, and spilled tool outputs to a unique directory under the host's state or temp directory (`subzero-dsh`, `subzero-codex`, `subzero-mcp`, or Pi's agent directory). Subzero never writes session state into your repository.
- **Scrubbed shell environment.** Standalone MCP, Kimi, and Codex strip API keys, tokens, passwords, custom `env_key` credentials, and `DATABASE_URL`-style secrets from child bash environments. Set `SUBZERO_BASH_INHERIT_SECRETS=1` only when a task explicitly needs credentials.
- **Codex workspace guard.** Codex `delegate` resolves `workdir` from the current Codex session's `SessionStart` record (matched by parent PID) and refuses paths outside that workspace root unless `SUBZERO_CODEX_ALLOWED_ROOTS` or `SUBZERO_CODEX_ALLOW_OUTSIDE_WORKDIR=1` is set.
- **Provider pricing.** Set `SUBZERO_PRICE_INPUT`, `SUBZERO_PRICE_CACHED_INPUT`, `SUBZERO_PRICE_CACHE_WRITE`, and `SUBZERO_PRICE_OUTPUT` (USD per 1M tokens) for standalone MCP and Codex to display dollar costs and enforce `max_cost_usd`. DSH and Pi read token usage directly from the host.

---

## FAQ

<details>
<summary><strong>Why not run the main agent in FreeHand mode too?</strong></summary>

Main agents exist to collaborate with you. Clarifying ambiguous goals, reviewing plans, and asking before destructive actions are features in the main loop. Subagents receive a bounded task brief and run unattended, so human-interaction scaffolding there is pure friction. Subzero keeps the two roles separate.
</details>

<details>
<summary><strong>How is Subzero different from microsoft/FreeHand or dsh-freehand?</strong></summary>

[`microsoft/FreeHand`](https://github.com/microsoft/FreeHand) is a standalone Python harness with no sandbox and no subagent system. [`dsh-freehand`](https://github.com/overboming/dsh-freehand) replaces the entire DeepSeek Harness main session preset and shares one `.freehand/context.json` per workspace. Subzero is a self-contained TypeScript engine built specifically for **parallel subagent delegation** across four hosts, with per-child isolated transcripts and host-native sandboxing.
</details>

<details>
<summary><strong>Does Subzero work with smaller or older models?</strong></summary>

Usually it should stay off for them. The FreeHand paper demonstrates a capability reversal: on GPT-6 Sol, Claude Sonnet 5.5, and DeepSeek V4.1 Flash, structured first-party harnesses beat the minimal loop by 5.1 to 6.7 pp. Subzero's `auto` policy encodes that finding and routes lower-tier models away from the minimal loop by default.
</details>

<details>
<summary><strong>Does Subzero send my code or transcripts to a third party?</strong></summary>

No. Subzero runs locally and talks only to the model provider configured in your host (or `SUBZERO_API_BASE`). Transcripts and tool outputs stay in local per-session directories. There is no telemetry.
</details>

<details>
<summary><strong>What happens if a subagent edits its transcript badly?</strong></summary>

Malformed JSON or unpaired tool calls are rejected locally with feedback to the model, and the previous context is kept. If the model API rejects an edited transcript with HTTP 400, Subzero restores the exact pre-edit snapshot (including any tool outputs produced during that turn) and tells the model why.
</details>

---

## Documentation

- [Architecture and action plan](research/04-architecture-and-action-plan.md)
- [FreeHand paper and source deep dive](research/01-freehand-deep-dive.md)
- [DeepSeek Harness adapter](packages/dsh/README.md)
- [Pi adapter](packages/pi/README.md)
- [Kimi Code adapter](packages/kimi/README.md)
- [OpenAI Codex adapter](packages/codex/README.md)
- [Verification skill and feature map](.agents/skills/verify-subzero/SKILL.md)
- [Changelog](CHANGELOG.md)

## Contributing and community

Start with [CONTRIBUTING.md](CONTRIBUTING.md). High-value contributions include a metered subagent-vs-native benchmark suite, a new host adapter, or a reproducible failure against `scripts/verify-dsh-e2e.mjs` or `scripts/verify-tui-e2e.mjs`.

Run the full check before opening a pull request.

```bash
pnpm run check
node scripts/verify-dsh-e2e.mjs
node scripts/verify-tui-e2e.mjs
```

- [LINUX DO community](https://linux.do/)

## More projects by [@qybaihe](https://github.com/qybaihe)

- **[BLA (Blind LLM Agents)](https://github.com/qybaihe/bla)** · Open-source blue-team defense CLI and MCP server protecting client-side artifacts against AI reverse-engineering agents.
- **[BotArk](https://github.com/qybaihe/botark)** · Native macOS, Windows, iOS, and Android workspace unifying AI bots with multi-agent rooms and approval-gated local MCP.
- **[mu (μ)](https://github.com/qybaihe/mu)** · Coding agent harness with a tiny judgment kernel (+9.5 pp on Terminal-Bench 2.1).

## License

Subzero's design adapts Microsoft Research's *Freehand: The Bitter Lesson Comes to Agent Harnesses* ([arXiv:2612.02442](https://arxiv.org/abs/2612.02442), [`microsoft/FreeHand`](https://github.com/microsoft/FreeHand), MIT). Subzero is an independent TypeScript implementation.

Licensed under the [MIT License](LICENSE).

## Star history

<a href="https://www.star-history.com/?repos=qybaihe%2Fsubzero&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
   <img alt="Star history chart for qybaihe/subzero" src="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
 </picture>
</a>
