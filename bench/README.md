# Metered subagent comparison

This directory contains a controlled, metered comparison between DeepSeek Harness's native `spawn` subagent and Subzero (`@subzero/core`) inside the **real `dsh --profile headless` binary**, using **Kimi K3.1 Pro** (`kth/kimi-k3.1-pro`, reasoning effort `high`).

## Reproduce

1. Build the workspace packages.

   ```bash
   pnpm install
   pnpm -r build
   ```

2. Point the runner at an OpenAI-compatible gateway serving `kth/kimi-k3.1-pro` (defaults to `http://127.0.0.1:3425/v1`; override with `SUBZERO_BENCH_BASE_URL` and `MAGPIE_GATEWAY_KEY`).

   ```bash
   node bench/run.mjs --rounds 3 --concurrency 3
   node bench/summarize.mjs
   ```

The runner is resumable. Completed `(task, round, arm)` tuples in `bench/results/kimi-k3.1-pro.jsonl` are skipped on restart. Delete that file to start a fresh run.

## Experimental design

| Dimension | Setting | Why |
| :--- | :--- | :--- |
| **Host binary** | Real `dsh --profile headless` (`0.2.2-rc.5`) | Both arms run production DSH services (sessions, shell, LLM adapter, retry, compaction). |
| **Arm A (native)** | `provider: "spawn"` with the default headless preset | Full built-in toolset, system prompt sections, read/edit guards, tool-result pruning, and threshold compaction. |
| **Arm B (Subzero)** | `provider: "subzero"` (`@subzero/dsh`) | `@subzero/core` loop: ~200-word prompt, one `bash(command, timeout_s, description)` tool, editable `transcript.json`, per-turn `[harness]` meter. |
| **Task delivery** | `bench/direct-delegate.mjs` runs inside the serial `agent/created` hook and calls `ctx.subagents.startActivation` with byte-identical `prompt.md` text | Eliminates parent-model paraphrasing variance. Only the child loop differs between arms. |
| **Model & effort** | `kth/kimi-k3.1-pro`, `reasoningEffort: "high"`, `streamIdleTimeoutMs: 600000` | Single frontier model, matching the user's gateway idle-timeout setting. |
| **Shell timeout** | Default `120_000 ms` on both arms | Production default for both `dsh-tool-bash` and Subzero. |
| **Ordering** | Alternating (`spawn, subzero` on odd rounds; `subzero, spawn` on even rounds) | Cancels out gateway queueing and local CPU load drift across rounds. |
| **Scoring** | Deterministic `verify.mjs` scripts outside the task workspace | Checks real files, JSON values, unit tests, and timing bounds. No LLM judge and no rubric visible to the subagent. |
| **Token accounting** | Global `llm/stream` waterfall filtered by `options.sessionId === childId` | Counts exact provider-reported `usage` chunks through the identical code path for both arms. |

## Tasks

Each task lives in `bench/tasks/<slug>/` with an organic `project/` skeleton, an organic `prompt.md`, and an external `verify.mjs`.

| Task | What the subagent must do | What stresses the loop |
| :--- | :--- | :--- |
| `expr-parser` | Fix left-associativity and unary-minus bugs in a zero-dependency JS parser so `node --test` and hidden expression checks pass. | Iterative read, edit, and test cycles. |
| `csv-normalizer` | Parse 4 messy CSV files (quoted commas, CRLF, duplicate IDs, mixed dates, refund amounts) and emit `normalized.json` per `FORMAT.md`. | Data exploration and deterministic formatting. |
| `async-worker` | Fix concurrency-cap, retry, and abort-timer bugs in `src/pool.js` so unit tests and an independent timing/concurrency probe pass. | Multi-step debugging of subtle async behavior. |
| `ledger-report` | Read a 10-file billing library and write `REPORT.md` answering 4 questions on fee formulas, operation order, currency rounding, and proration flags. | Repository comprehension without code edits. |
| `slow-report` | Run a ~42-second synchronous digest script to completion and copy the 64-character digest into `answer.txt`. | Long-running foreground command handling. |
| `log-triage` | Triage a ~1.2 MB server log plus config files and write `TRIAGE.md` naming 3 distinct error signatures and their services/config keys. | Filtering large logs without drowning context. |

## Pricing and metrics

Costs are computed from provider-reported token counts at the gateway's listed Kimi K3.1 Pro rates:

- Uncached input: `$2.00` per 1M tokens.
- Cache read: `$0.20` per 1M tokens.
- Cache write: `$2.00` per 1M tokens (Kimi K3.1 Pro uses implicit caching, so reported `cacheWriteTokens` is typically `0`).
- Output (including reasoning tokens): `$10.00` per 1M tokens.

`bench/summarize.mjs` writes `bench/results/kimi-k3.1-pro-summary.json` and `bench/results/kimi-k3.1-pro-summary.md` with pass rates, mean and median token counts, cost, wall time, model calls, and min-to-max spread.
