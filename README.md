<p align="center">
  <img src="docs/assets/logo.svg" alt="Subzero logo" width="96" />
</p>

<h1 align="center">Subzero</h1>

<p align="center">
  <strong>Calm above the surface. Zero-bloat subagents below.</strong><br />
  Minimal single-shell subagents for DeepSeek Harness, Pi, Kimi Code, and OpenAI Codex, powered by one shared TypeScript core.
</p>

<p align="center">
  <strong>94.4% pass rate · 83% fewer input tokens · 58% lower cost</strong><br />
  <sub>Measured on Kimi K3.1 Pro across 36 real subagent runs. <a href="#-benchmarks">See benchmarks ↓</a></sub>
</p>

<p align="center">
  <a href="https://github.com/qybaihe/subzero/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/qybaihe/subzero/ci.yml?branch=main&style=for-the-badge&label=CI" /></a>
  <a href="#-one-line-install--start"><img alt="Hosts" src="https://img.shields.io/badge/Hosts-DSH_·_Pi_·_Kimi_·_Codex-0ea5e9?style=for-the-badge" /></a>
  <a href="#-benchmarks"><img alt="Measured" src="https://img.shields.io/badge/Kimi_K3.1_Pro--83%25_Input_Tokens-2563eb?style=for-the-badge" /></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/License-MIT-38bdf8?style=for-the-badge" /></a>
</p>

<details>
<summary>Read this page in another language</summary>

**English** · [简体中文](docs/readme/README_zh.md) · [繁體中文](docs/readme/README_zh-TW.md) · [日本語](docs/readme/README_ja.md) · [한국어](docs/readme/README_ko.md) · [Türkçe](docs/readme/README_tr.md) · [Русский](docs/readme/README_ru.md) · [Tiếng Việt](docs/readme/README_vi.md) · [ไทย](docs/readme/README_th.md) · [Deutsch](docs/readme/README_de.md) · [Español](docs/readme/README_es.md) · [Français](docs/readme/README_fr.md) · [Українська](docs/readme/README_uk.md) · [Polski](docs/readme/README_pl.md) · [Português (Brasil)](docs/readme/README_pt-BR.md) · [العربية](docs/readme/README_ar.md) · [فارسی](docs/readme/README_fa.md) · [Bahasa Indonesia](docs/readme/README_id.md) · [Italiano](docs/readme/README_it.md) · [Ελληνικά](docs/readme/README_el.md) · [മലയാളം](docs/readme/README_ml.md) · [Roman Urdu](docs/readme/README_ur-Latn.md) · [Română](docs/readme/README_ro.md)

</details>

<p align="center">
  <img src="docs/assets/subzero-banner.svg" alt="Subzero banner" width="100%" />
</p>

**Subzero** splits your coding agent at the waterline. Above the surface, your main agent keeps its full tools, questions, and approvals. Below the surface, delegated subagents run unattended on a single sandboxed shell, prune their own `transcript.json`, and report a live `[harness]` usage meter every turn, all on one shared TypeScript core (`@subzero/core`).

- **Main agent stays interactive.** Nothing changes in your normal conversation.
- **Subagents get one tool.** `bash(command, timeout_s, description)` with model-chosen timeouts.
- **Subagents edit their own context.** Each child prunes `transcript.json` with shell commands.
- **Every turn shows a meter.** `[harness] turn N | context C | total in I (cached K) out O | $D | M min elapsed`.
- **Host sandbox stays on.** DSH `ctx.shell` and Codex Seatbelt/Landlock are inherited.

> [!NOTE]
> Subzero works best with frontier models. On smaller models, the default `auto` policy keeps your host's native subagent.

---

## 🚀 One-line install & start

Requires Node.js `>=22.19.0`. Pick your coding agent below.

### DeepSeek Harness

**Desktop / Web app:** open **Plugins → Add plugin**, paste this URL, and click **Install**:

```text
https://github.com/qybaihe/subzero/releases/latest/download/subzero-dsh.tgz
```

**Or one-line CLI install:**

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- dsh
```

**Start:** open DeepSeek Harness (or run `dsh web`), start a **new session**, and ask the agent to delegate a task to `subagent_freehand`.

### Pi

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- pi
```

**Start:** run `pi`. Ask it to use `subagent` for a task, and press `Ctrl+O` in the TUI to expand the subagent card.

### Kimi Code

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- kimi
```

**Start:** run `kimi` (or `/reload` in an open session). Set `SUBZERO_API_KEY` (or `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `DEEPSEEK_API_KEY` / `MOONSHOT_API_KEY`) in your environment. Built-in `Agent` calls automatically route to `mcp__subzero__delegate`.

### OpenAI Codex

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- codex
```

**Start:** run `codex`, open `/hooks` once, and approve Subzero's `SessionStart` hook. Then ask Codex to delegate a task with `mcp__subzero__delegate`. Your project directory is detected automatically.

### Then ask your agent

```text
Delegate fixing the failing tests to a subagent. Give it the test command and ask for a handoff listing changed files and test output.
```

---

## 🧠 How it works

Subzero separates human interaction from unattended execution at the waterline.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/subzero-architecture-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/subzero-architecture-light.svg" />
    <img src="docs/assets/subzero-architecture-light.svg" alt="Subzero waterline architecture: interactive main agent above the surface, single-shell Subzero subagent loop below" width="100%" />
  </picture>
</p>

### Core principles

1. **Split at the waterline.** Main agents need rich tools, confirmation dialogs, and plans because a human steers them. Delegated subagents receive a bounded brief and run unattended, so human-interaction scaffolding turns into wasted turns and tokens.
2. **One composable tool (`bash`).** Replacing 30+ specialized tools with `bash(command, timeout_s, description)` drops static prefix overhead from ~6,500 tokens to ~505 tokens and lets frontier models batch inspections, edits, and tests in a single turn with model-chosen timeouts (1 to 86,400 s).
3. **Model-edited working memory.** Instead of lossy threshold compaction, each subagent owns an isolated `transcript.json` and trims noisy build logs at natural subtask boundaries. Invalid JSON or broken tool-call pairs are rejected locally, and HTTP 400 errors roll back to the last accepted snapshot.
4. **Live cost awareness and capability routing.** Appending `[harness] turn N | context C | total in I (cached K) out O | $D | M min elapsed` lets the model observe context growth and prune proactively. Lower-tier models still benefit from structured guardrails, so the default `auto` policy routes them back to the host's native subagent.

| Host | Tool name | What you see |
| :--- | :--- | :--- |
| DeepSeek Harness | `subagent_freehand` | Subagent result with final `[harness]` meter |
| Pi | `subagent` | Native TUI card with live status, cost, and `Ctrl+O` details |
| Kimi Code | `mcp__subzero__delegate` | `subzero: delegate` tool row (`Agent` calls rerouted) |
| OpenAI Codex | `mcp__subzero__delegate` | Native MCP call inside `codex sandbox` |

---

## 📊 Benchmarks

### 1. Real metered runs (Kimi K3.1 Pro)

36 real subagent runs on `kth/kimi-k3.1-pro` (`reasoningEffort: high`) inside DeepSeek Harness `0.2.2-rc.5`: 6 coding/research tasks × 3 alternating rounds × 2 arms. Both arms received byte-identical task prompts. Raw data and scripts live in [`bench/`](bench/README.md).

| Metric (18 runs per arm) | Native `spawn` | Subzero | Change |
| :--- | ---: | ---: | ---: |
| **Verifier pass rate** | 15/18 (83.3%) | **17/18 (94.4%)** | +2 passed runs |
| **Mean input tokens** (incl. cache) | 122,563 | **21,144** | **-83%** (median -85%) |
| **Mean output tokens** | 3,677 | **2,333** | **-37%** |
| **Mean cost per task** (list prices) | $0.0956 | **$0.0400** | **-58%** |
| **Mean wall time** | 175.7s | **86.6s** | **-51%** |
| **Mean model calls per task** | 9.3 | **3.6** | **-61%** |

| Task | Native pass | Subzero pass | Native in-tok | Subzero in-tok | Native cost | Subzero cost |
| :--- | :---: | :---: | ---: | ---: | ---: | ---: |
| `expr-parser` | 3/3 | 3/3 | 98,717 | **19,958** | $0.0705 | **$0.0370** |
| `csv-normalizer` | 3/3 | 3/3 | 104,732 | **12,116** | $0.0845 | **$0.0365** |
| `async-worker` | 3/3 | 3/3 | 240,464 | **44,150** | $0.1861 | **$0.0852** |
| `ledger-report` | 0/3 | **2/3** | 82,845 | **17,486** | $0.0712 | **$0.0348** |
| `log-triage` | 3/3 | 3/3 | 179,142 | **30,690** | $0.1369 | **$0.0418** |
| `slow-report` | 3/3 | 3/3 | 29,476 | **2,461** | $0.0245 | **$0.0048** |

### 2. Static prefix overhead (no model calls)

Every turn pays for the system prompt and tool schemas before any task text. This estimate requires zero model calls.

| Source | Tools sent each turn | Static prompt + schemas | Approx. tokens |
| :--- | :---: | :---: | ---: |
| Native DSH subagent | 34 | Audited harness prefix ([source](https://arxiv.org/abs/2612.02442)) | ~6,500 |
| **Subzero** | **1** (`bash`) | 208-word prompt (1,268 chars) + 752-char schema = **2,020 chars** | **~505** |

**Limits.** Benchmark 1 covers 6 self-contained tasks on 1 model and 1 host (input-token range: native 24.7k to 263.5k, Subzero 1.4k to 96.7k). The 4 `ledger-report` failures occurred when a subagent's chat summary mentioned proration behavior that its `REPORT.md` file omitted; verifiers were frozen before the run. Benchmark 2 is a character-count estimate at ~4 chars/token, not a tokenizer measurement.

---

## 🔬 Built on FreeHand

Subzero's minimal subagent loop is built on the research findings of **FreeHand** by Microsoft Research.

- **Paper:** [*The Bitter Lesson Comes to Agent Harnesses*](https://arxiv.org/abs/2612.02442) (`arXiv:2612.02442`)
- **Official repository:** [`microsoft/FreeHand`](https://github.com/microsoft/FreeHand) (MIT License)

In the FreeHand study across 5 benchmarks and 3 frontier model families, stripping prescriptive prompts, fine-grained tools, and automatic summarizers down to a descriptive ~200-word prompt, a self-timed shell, editable context, and a usage meter improved mean accuracy by **+5.1 pp** at **49% lower cost** on frontier models. On smaller models, the effect reversed and first-party scaffolding scored higher.

Subzero translates those findings into a production TypeScript subagent engine (`@subzero/core`) designed specifically for unattended delegation inside existing coding agents.

| Dimension | [microsoft/FreeHand](https://github.com/microsoft/FreeHand) | Subzero |
| :--- | :--- | :--- |
| **Role** | Standalone single-agent research harness (Python) | Multi-host subagent layer in TypeScript (`@subzero/core`) |
| **Main agent** | Replaces the entire interactive harness | Keeps your host's main agent untouched; replaces delegated subagents |
| **Context state** | Single local transcript file | Isolated per-child `transcript.json` with rollback snapshots |
| **Execution boundary** | Unsandboxed local shell | Inherits host sandboxes (DSH `ctx.shell`, Codex Seatbelt/Landlock) |
| **Lower-tier models** | Single loop for all models | Default `auto` policy routes smaller models back to the host's native subagent |

---

## ❓ FAQ

<details>
<summary><strong>Does Subzero change my main agent?</strong></summary>
No. Your main agent keeps its existing tools, prompts, and approval flow. Subzero only handles tasks delegated to a subagent.
</details>

<details>
<summary><strong>Does it work with smaller models?</strong></summary>
Smaller models often need structured guardrails. The default `auto` policy routes lower-tier models back to the host's native subagent. You can override this with `policy: { mode: "always" }`.
</details>

<details>
<summary><strong>Where are transcripts stored?</strong></summary>
Each subagent writes to its own isolated directory under the host state or system temp directory. Subzero never writes session files into your repository, and sends no telemetry.
</details>

<details>
<summary><strong>Can I install from source instead?</strong></summary>
Yes. Clone the repo, run `pnpm install && pnpm -r build`, and follow the per-host guide in [`packages/dsh`](packages/dsh/README.md), [`packages/pi`](packages/pi/README.md), [`packages/kimi`](packages/kimi/README.md), or [`packages/codex`](packages/codex/README.md).
</details>

---

## 📚 Links & credits

- [Benchmark methodology & raw results](bench/README.md)
- [Contributing guide](CONTRIBUTING.md) · [Changelog](CHANGELOG.md)
- Research foundation: [microsoft/FreeHand](https://github.com/microsoft/FreeHand) · [*The Bitter Lesson Comes to Agent Harnesses*](https://arxiv.org/abs/2612.02442)
- More projects by [@qybaihe](https://github.com/qybaihe): [BLA](https://github.com/qybaihe/bla) · [BotArk](https://github.com/qybaihe/botark) · [mu (μ)](https://github.com/qybaihe/mu)
- Community partner: [LINUX DO](https://linux.do/)

## 📄 License

[MIT](LICENSE)

## Star history

<a href="https://www.star-history.com/?repos=qybaihe%2Fsubzero&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
   <img alt="Star history chart for qybaihe/subzero" src="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
 </picture>
</a>
