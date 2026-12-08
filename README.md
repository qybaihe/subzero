<p align="center">
  <img src="docs/assets/logo.svg" alt="Subzero logo" width="96" />
</p>

<h1 align="center">Subzero</h1>

<p align="center">
  <strong>Interactive main agent. Minimal single-shell subagents.</strong><br />
  Drop-in FreeHand subagent engine for DeepSeek Harness, Pi, Kimi Code, OpenAI Codex, and any MCP client, built on one TypeScript core.
</p>

<p align="center">
  <strong>94.4% pass rate · 83% fewer input tokens · 58% lower cost · 3.6 model calls/task</strong><br />
  <sub>Measured on Kimi K3.1 Pro across 36 real subagent runs in DeepSeek Harness. <a href="#benchmarks">See benchmarks</a></sub>
</p>

<p align="center">
  <a href="https://github.com/qybaihe/subzero/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/qybaihe/subzero/ci.yml?branch=main&style=for-the-badge&label=CI" /></a>
  <a href="#quick-start"><img alt="Hosts" src="https://img.shields.io/badge/Hosts-DSH_·_Pi_·_Kimi_·_Codex_·_MCP-0ea5e9?style=for-the-badge" /></a>
  <a href="#benchmarks"><img alt="Measured" src="https://img.shields.io/badge/Kimi_K3.1_Pro--83%25_Input_Tokens-2563eb?style=for-the-badge" /></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/License-MIT-38bdf8?style=for-the-badge" /></a>
</p>

<details>
<summary>Read this page in another language</summary>

**English** · [简体中文](docs/readme/README_zh.md) · [繁體中文](docs/readme/README_zh-TW.md) · [日本語](docs/readme/README_ja.md) · [한국어](docs/readme/README_ko.md) · [Türkçe](docs/readme/README_tr.md) · [Русский](docs/readme/README_ru.md) · [Tiếng Việt](docs/readme/README_vi.md) · [ไทย](docs/readme/README_th.md) · [Deutsch](docs/readme/README_de.md) · [Español](docs/readme/README_es.md) · [Français](docs/readme/README_fr.md) · [Українська](docs/readme/README_uk.md) · [Polski](docs/readme/README_pl.md) · [Português (Brasil)](docs/readme/README_pt-BR.md) · [العربية](docs/readme/README_ar.md) · [فارسی](docs/readme/README_fa.md) · [Bahasa Indonesia](docs/readme/README_id.md) · [Italiano](docs/readme/README_it.md) · [Ελληνικά](docs/readme/README_el.md) · [മലയാളം](docs/readme/README_ml.md) · [Roman Urdu](docs/readme/README_ur-Latn.md) · [Română](docs/readme/README_ro.md)

</details>

<p align="center">
  <img src="docs/assets/subzero-banner.svg" alt="Subzero banner" width="100%" />
</p>

## Why Subzero

Coding agents send 30+ tool schemas, confirmation prompts, and planning rules on every turn. That design fits a main session where a human steers each step. When the main agent delegates a bounded task to an unattended subagent, those extra tools and prompts pay ~6,500 static tokens per turn and push the model toward fragmented single-file tool calls.

Subzero keeps your main agent unchanged and runs delegated subagents on `@subzero/core`:

- **~217-word prompt + 1 tool (`~520` static tokens).** Each child receives only `bash(command, timeout_s, description)` with model-chosen timeouts (`1` to `86400` seconds, default `120`).
- **Self-edited working memory.** Each child owns an isolated `transcript.json` outside your repo and trims noisy build or test logs with shell commands, including mid-turn synchronization across multi-call turns. Invalid JSON or broken tool-call pairs are rejected locally; provider HTTP 400 errors roll back to `transcript.last_good.json`.
- **Parallel fan-out and Git worktree isolation.** Pi and MCP support parallel `tasks` batches (up to 8 tasks, bounded by a concurrency semaphore) with optional `isolation: "worktree"` so concurrent writers edit detached worktrees and export `changes.patch` without stepping on each other.
- **Per-turn cost, turn, and wall-clock budgets.** Every turn appends `[harness] turn N | context C | total in I (cached K) out O | $D | M min elapsed`, backed by `max_turns`, `max_cost_usd`, and `max_duration_s` hard caps.
- **Host sandboxes and secret scrubbing.** DeepSeek Harness children inherit `ctx.shell` and `ctx.sandboxPolicy`; Codex children execute inside `codex sandbox --permission-profile :workspace`; Pi, MCP, Kimi, and Codex scrub API keys and connection strings from child shell environments by default.
- **Capability-aware routing (`auto` policy).** Frontier models run on Subzero; lower-tier models route back to the host's native subagent.

---

## Host support at a glance

| Host / Package | Model-facing tool | Parallelism & isolation | Sandbox & secrets | Lower-tier fallback (`auto`) |
| :--- | :--- | :--- | :--- | :--- |
| **DeepSeek Harness** ([`@subzero/dsh`](packages/dsh/README.md)) | `subagent_freehand` (or override `subagent`) | Host-managed | Inherits `ctx.shell` + `ctx.sandboxPolicy` | Automatic fallback to native `spawn` |
| **Pi** ([`@subzero/pi`](packages/pi/README.md)) | `subagent` (`freehand_subagent` on conflict) | `tasks` array (up to 8, 4 concurrent) + `isolation: "worktree"` | Secret-scrubbed env + process-group kill | Configurable via `policy` / `SUBZERO_POLICY` |
| **Kimi Code** ([`@subzero/kimi`](packages/kimi/README.md)) | `mcp__subzero__delegate` (`Agent` rerouted) | `tasks` array + process semaphore + `isolation: "worktree"` | Secret-scrubbed env + process-group kill | `PreToolUse` capability filter + native `Agent` |
| **OpenAI Codex** ([`@subzero/codex`](packages/codex/README.md)) | `mcp__subzero__delegate` | `tasks` array + process semaphore + `isolation: "worktree"` | `codex sandbox :workspace` + secret-scrubbed env | Returns bypass notice to use `spawn_agent` |
| **Any MCP Client** ([`@subzero/mcp`](packages/mcp/README.md)) | `delegate` (stdio + `notifications/progress`) | `tasks` array + process semaphore + `isolation: "worktree"` | Secret-scrubbed env + process-group kill | Actionable bypass error (`SUBZERO_POLICY=always` overrides) |

---

## Quick start

Requires Node.js `>=22.19.0`. Pick your host below.

### DeepSeek Harness

In the Desktop or Web app, open **Plugins -> Add plugin**, paste this URL, and click **Install**:

```text
https://github.com/qybaihe/subzero/releases/latest/download/subzero-dsh.tgz
```

Or install from the CLI:

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- dsh
```

Start a **new session** and ask the agent to delegate a task with `subagent_freehand` (see [`packages/dsh`](packages/dsh/README.md) to make Subzero back the default `subagent` tool).

### Pi

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- pi
```

Run `pi` and ask it to delegate a single task or a parallel batch (`tasks`, optionally with `isolation: "worktree"`) using `subagent`. Press `Ctrl+O` in the TUI to expand live per-child progress, prompts, Markdown handoffs, and `[harness]` meters.

### Kimi Code

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- kimi
```

Export an API key (`SUBZERO_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `DEEPSEEK_API_KEY`, or `MOONSHOT_API_KEY`), then run `kimi` (or `/reload` in an open session). The installer enables `--route-agent`, so frontier `Agent` and `AgentSwarm` calls redirect to `mcp__subzero__delegate` while lower-tier models stay on native `Agent`.

### OpenAI Codex

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- codex
```

Export `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, or `SUBZERO_API_KEY` (Subzero does not read ChatGPT OAuth tokens from `~/.codex/auth.json`). Run `codex`, open `/hooks` once to trust Subzero's `SessionStart` hook for automatic `workdir` detection, and delegate with `mcp__subzero__delegate`. Set `SUBZERO_REDIRECT_NATIVE=1` to redirect native `spawn_agent` calls.

### Try a prompt

```text
Delegate fixing the failing tests to a subagent. Give it the exact test command and ask for a handoff listing changed files, verification output, and remaining risks.
```

---

## Architecture and loop lifecycle

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/subzero-architecture-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/subzero-architecture-light.svg" />
    <img src="docs/assets/subzero-architecture-light.svg" alt="Subzero architecture: interactive main agent above, single-shell Subzero subagent loop below" width="100%" />
  </picture>
</p>

Each delegated child runs an isolated state loop inside `@subzero/core`:

1. **Policy check and workspace setup.** `decidePolicy(route, policy)` checks `allowedModels`, `deniedModels`, and built-in capability tiers. Lower-tier models exit immediately with `bypassed_policy` (`0` model calls). When `isolation: "worktree"` is requested, Subzero creates a detached Git worktree for the child and prunes orphan session directories older than 7 days.
2. **Pre-turn transcript check.** Before calling the model, `FileTranscriptStore` hashes `transcript.json`. If the child edited its own transcript in a previous bash command, Subzero validates JSON schema and `tool_call`/`tool_result` pairing before adopting the edit.
3. **Resilient model call with rollback safety.** Subzero sends the minimal system prompt, `transcript.json` items, and the single `bash` tool schema, with exponential backoff on transient HTTP `429`/`5xx` errors and SSE idle-stream timeouts. If the provider rejects an unaccepted transcript edit with HTTP `400`, Subzero restores `transcript.last_good.json`, appends an error note, and retries the turn immediately.
4. **Sandboxed bash execution and output spill.** Tool calls run with model-selected `timeout_s` (clamped to any remaining `maxDurationS` budget). Full stdout/stderr is saved to `<sessionDir>/log/outputs/t001_c1.txt`, while inline output over `40,000` chars is middle-truncated with a pointer to the saved file.
5. **Mid-turn edit sync and `[harness]` meter.** Subzero syncs `transcript.json` across multi-call turns, appends the `[harness]` usage meter, emits live progress events, enforces `max_turns` / `max_cost_usd` / `max_duration_s`, and exports `changes.patch` if a detached worktree was modified.

What the child sees after every turn:

```text
[harness] turn 4 | context 5,692 / 1,048,576 tokens | total in 11,214 (cached 5,040) out 2,200 | $0.04 | 1.0 min elapsed
```

---

## Configuration reference

| Variable / Option | Default | Effect |
| :--- | :--- | :--- |
| `SUBZERO_MODEL` | Host / frontier default | Default child model ID (`provider/id` supported in Codex and Pi). |
| `SUBZERO_PROVIDER` | Auto-inferred | `openai-responses`, `openai-chat`, or `anthropic`. |
| `SUBZERO_API_BASE` | Provider default | Custom OpenAI-compatible or Anthropic base URL. |
| `SUBZERO_API_KEY` | Provider key env vars | API key for standalone MCP, Kimi, and Codex servers. |
| `SUBZERO_POLICY` | `auto` | `auto` (frontier on Subzero, lower-tier bypassed), `always`, or `never`. |
| `SUBZERO_MAX_CONCURRENCY` | `4` | Max concurrent child runs per MCP server or Pi parallel batch (`1` to `32`). |
| `SUBZERO_MAX_RETRIES` | `2` | Retries on transient HTTP `408`/`429`/`5xx` and network errors (`0` to `10`). |
| `SUBZERO_STREAM_IDLE_TIMEOUT_MS` | `300000` | Max idle milliseconds between SSE stream chunks before aborting (`5` min). |
| `SUBZERO_BASH_INHERIT_SECRETS` | `0` | Set `1` to pass secret env vars (`*_KEY`, `*_TOKEN`, `DATABASE_URL`) into child bash. |
| `isolation` | `"shared"` | `"shared"` (current `workdir`) or `"worktree"` (detached Git worktree + `changes.patch`). |
| `max_turns` / `maxTurns` | `1000` | Hard turn cap per child run. |
| `max_cost_usd` / `maxCostUsd` | Unset | Hard USD spend cap per child run (requires known model pricing). |
| `max_duration_s` / `maxDurationS` | Unset | Hard wall-clock budget in seconds per child run (`1` to `86400`). |

---

## Benchmarks

### 1. Controlled end-to-end runs (Kimi K3.1 Pro)

36 real subagent runs on `kth/kimi-k3.1-pro` (`reasoningEffort: high`) inside `dsh --profile headless` (`0.2.2-rc.5`): 6 tasks x 3 alternating rounds x 2 arms. A hook passed byte-identical `prompt.md` files directly to `ctx.subagents.startActivation`, eliminating parent-agent paraphrasing variance. External `verify.mjs` scripts graded the workspace after exit. Reproduction scripts and raw JSONL logs live in [`bench/`](bench/README.md).

| Metric (18 runs per arm) | Native `spawn` | Subzero | Change |
| :--- | ---: | ---: | ---: |
| **Verifier pass rate** | 15/18 (83.3%) | **17/18 (94.4%)** | +2 passed runs |
| **Mean input tokens** (incl. cache) | 122,563 | **21,144** | **-83%** (median -85%) |
| **Mean uncached input tokens** | 19,075 | **6,920** | **-64%** |
| **Mean output tokens** | 3,677 | **2,333** | **-37%** |
| **Mean cost per task** (list prices) | $0.0956 | **$0.0400** | **-58%** |
| **Mean wall time** (median p50) | 175.7s (83.4s) | **86.6s (62.8s)** | **-51%** (p50 -25%) |
| **Mean model calls per task** | 9.3 | **3.6** | **-61%** |

| Task | Native pass | Subzero pass | Native in-tok | Subzero in-tok | Native cost | Subzero cost |
| :--- | :---: | :---: | ---: | ---: | ---: | ---: |
| `expr-parser` | 3/3 | 3/3 | 98,717 | **19,958** | $0.0705 | **$0.0370** |
| `csv-normalizer` | 3/3 | 3/3 | 104,732 | **12,116** | $0.0845 | **$0.0365** |
| `async-worker` | 3/3 | 3/3 | 240,464 | **44,150** | $0.1861 | **$0.0852** |
| `ledger-report` | 0/3 | **2/3** | 82,845 | **17,486** | $0.0712 | **$0.0348** |
| `log-triage` | 3/3 | 3/3 | 179,142 | **30,690** | $0.1369 | **$0.0418** |
| `slow-report` | 3/3 | 3/3 | 29,476 | **2,461** | $0.0245 | **$0.0048** |

### 2. Static prefix overhead (zero model calls)

| Subagent runtime | Tools sent per turn | Static prompt + tool schemas | Approx. tokens |
| :--- | :---: | :--- | ---: |
| Native DSH `spawn` | 34 | Audited harness prefix ([source](https://arxiv.org/abs/2612.02442)) | ~6,500 |
| **Subzero** | **1** (`bash`) | ~217-word prompt + single `bash` schema (~2,080 chars) | **~520** |

**Scope and limits.** Benchmark 1 tests 6 self-contained tasks on 1 frontier model and 1 host (input-token spread: native `24.7k` to `263.5k`, Subzero `1.4k` to `96.7k`; wall-time spread includes one `1,388.5s` native `async-worker` outlier, which is why both mean `-51%` and median `-25%` are reported above). All 4 `ledger-report` failures happened when the child stated the `prorateUpgrades=false` behavior in its final chat reply instead of writing the exact phrase into `REPORT.md`. Benchmark 2 divides UTF-8 character count by 4.

---

## Research foundation: FreeHand

Subzero builds on **FreeHand** by Microsoft Research:

- **Paper:** [*The Bitter Lesson Comes to Agent Harnesses*](https://arxiv.org/abs/2612.02442) (`arXiv:2612.02442`)
- **Repository:** [`microsoft/FreeHand`](https://github.com/microsoft/FreeHand) (MIT License)

Across 5 benchmarks and 3 frontier model families, FreeHand showed that replacing prescriptive prompts, 30+ specialized tools, and lossy auto-compaction with a ~200-word descriptive prompt, a self-timed shell, editable context, and a usage meter improved frontier accuracy by **+5.1 pp** at **49% lower cost**, while smaller models still scored higher with structured guardrails.

| Dimension | [microsoft/FreeHand](https://github.com/microsoft/FreeHand) | Subzero |
| :--- | :--- | :--- |
| **Scope** | Standalone single-agent research harness (Python) | Multi-host subagent engine in TypeScript (`@subzero/core`) |
| **Main agent** | Replaces the entire interactive session | Preserves your host's interactive main agent; replaces delegated subagents |
| **Working memory** | Single local transcript file | Per-child isolated `transcript.json` with pair validation, multi-call sync, and HTTP 400 rollback |
| **Parallelism** | Single process | Semaphore-bounded batch scheduling + optional `isolation: "worktree"` patch export |
| **Execution boundary** | Unsandboxed local shell | Host sandboxes (`ctx.shell`, `codex sandbox :workspace`) + secret env scrubbing |
| **Smaller models** | Same minimal loop for every model | `auto` policy routes lower-tier models back to native host subagents |

---

## Monorepo packages & development

```bash
git clone https://github.com/qybaihe/subzero.git
cd subzero
pnpm install
pnpm -r build
pnpm -r typecheck && pnpm -r test
```

- [`packages/core`](packages/core/README.md): Zero-host-dependency FreeHand loop, transcript store, semaphore/concurrency pool, Git worktree isolation, session TTL GC, capability policy, and `[harness]` meter.
- [`packages/dsh`](packages/dsh/README.md): DeepSeek Harness Cordis plugin (`SubagentProvider` + `subagent_freehand`).
- [`packages/pi`](packages/pi/README.md): Native Pi extension with single/parallel runner (`maxConcurrency: 4`), worktree isolation, and `@earendil-works/pi-tui` cards.
- [`packages/mcp`](packages/mcp/README.md): Standalone stdio MCP server supporting single and batch `delegate`, transient HTTP retries, SSE idle timeouts, `notifications/progress`, OpenAI Responses/Chat, and Anthropic Messages.
- [`packages/kimi`](packages/kimi/README.md): Kimi Code plugin bundle, atomic lockfile installer, and capability-aware `PreToolUse` `Agent`/`AgentSwarm` router.
- [`packages/codex`](packages/codex/README.md): OpenAI Codex plugin wrapping `codex sandbox :workspace` and `SessionStart` PID-ancestry workdir resolution.

---

## FAQ

<details>
<summary><strong>Does Subzero alter my main interactive agent?</strong></summary>
No. Your main agent keeps all of its tools, confirmation prompts, and planning workflows. Subzero runs only when a task is delegated to a subagent.
</details>

<details>
<summary><strong>What happens when I use a smaller or cheaper model?</strong></summary>
Under the default <code>auto</code> policy, lower-tier models (such as <code>gpt-5-mini</code>, <code>claude-sonnet-4-5</code>, <code>claude-haiku-4-5</code>, <code>deepseek-chat</code>, or <code>kimi-k2</code>) bypass Subzero so the host can run its native guarded subagent. Set <code>SUBZERO_POLICY=always</code> or <code>policy: { mode: "always" }</code> to force Subzero on every model.
</details>

<details>
<summary><strong>How do parallel subagents avoid overwriting each other's files?</strong></summary>
Pass <code>isolation: "worktree"</code> in Pi or MCP/Codex/Kimi delegations. Each child runs inside its own detached Git worktree; clean worktrees are removed automatically on exit, while dirty worktrees export a unified binary-safe patch (<code>changes.patch</code>) and report changed file paths to the parent agent.
</details>

<details>
<summary><strong>Where are transcripts and tool outputs stored?</strong></summary>
Each child writes to its own UUID directory under the host state folder (<code>~/.pi/agent/subzero/sessions/</code>) or OS temp directory (<code>os.tmpdir()/subzero-*</code>), with automatic 7-day stale session cleanup. Subzero never writes session files into your project checkout and sends zero telemetry.
</details>

---

## Links & credits

- [Benchmark methodology & raw data](bench/README.md) · [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md)
- Research foundation: [microsoft/FreeHand](https://github.com/microsoft/FreeHand) · [*The Bitter Lesson Comes to Agent Harnesses*](https://arxiv.org/abs/2612.02442)
- More projects by [@qybaihe](https://github.com/qybaihe): [BLA](https://github.com/qybaihe/bla) · [BotArk](https://github.com/qybaihe/botark) · [mu (μ)](https://github.com/qybaihe/mu)
- Community partner: [LINUX DO](https://linux.do/)

## License

[MIT](LICENSE)

## Star history

<a href="https://www.star-history.com/?repos=qybaihe%2Fsubzero&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
   <img alt="Star history chart for qybaihe/subzero" src="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
 </picture>
</a>
