# Metered comparison: native spawn vs Subzero (kth/kimi-k3.1-pro)

- Model: `kth/kimi-k3.1-pro` (reasoning effort: `high`)
- Host: DeepSeek Harness `0.2.2-rc.5` (`dsh --profile headless`)
- Design: byte-identical task prompts passed directly to `ctx.subagents.startActivation` (`spawn` vs `subzero`), alternating arm order per round.
- Tasks: 6 · Rounds per arm: 3 · Total subagent runs: 36
- Pricing (per 1M tokens): uncached input $2.00 · cache read $0.20 · cache write $2.00 · output $10.00

## Overall results

| Metric | Native `spawn` | Subzero | Ratio (Subzero / Native) |
| :--- | ---: | ---: | ---: |
| **Pass rate** | 15/18 (83.3%) | 17/18 (94.4%) | 2 runs |
| **Mean total input tokens** (incl. cache) | 122,563 | 21,144 | **0.17x** |
| **Median (p50) total input tokens** | 119,991 | 17,868 | **0.15x** |
| Mean uncached input tokens | 19,075 | 6,920 | 0.36x |
| Mean cached tokens (read + write) | 103,488 | 14,224 | 0.14x |
| **Mean output tokens** | 3,677 | 2,333 | **0.63x** |
| **Mean cost per task** | $0.0956 | $0.0400 | **0.42x** |
| **Median (p50) child wall time** | 83.4s | 62.8s | **0.75x** |
| **Mean child wall time** | 175.7s | 86.6s | **0.49x** |
| Mean child model calls | 9.3 | 3.6 | 0.38x |

## Per-task results (mean across rounds)

| Task | Native pass | Subzero pass | Native in-tok (mean) | Subzero in-tok (mean) | Native cost | Subzero cost | Native p50 time | Subzero p50 time |
| :--- | :---: | :---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `async-worker` | 3/3 | 3/3 | 240,464 | 44,150 | $0.1861 | $0.0852 | 280.0s | 228.2s |
| `csv-normalizer` | 3/3 | 3/3 | 104,732 | 12,116 | $0.0845 | $0.0365 | 114.9s | 68.2s |
| `expr-parser` | 3/3 | 3/3 | 98,717 | 19,958 | $0.0705 | $0.0370 | 81.6s | 66.8s |
| `ledger-report` | 0/3 | 2/3 | 82,845 | 17,486 | $0.0712 | $0.0348 | 81.6s | 62.6s |
| `log-triage` | 3/3 | 3/3 | 179,142 | 30,690 | $0.1369 | $0.0418 | 73.3s | 43.9s |
| `slow-report` | 3/3 | 3/3 | 29,476 | 2,461 | $0.0245 | $0.0048 | 71.0s | 59.2s |

## Run-to-run spread

| Arm | Total input tokens (min to max) | Cost per task (min to max) | Child wall time (min to max) |
| :--- | ---: | ---: | ---: |
| Native `spawn` | 24,691 to 263,495 | $0.0222 to $0.2320 | 53.8s to 1388.5s |
| Subzero | 1,380 to 96,713 | $0.0026 to $0.1228 | 33.7s to 287.2s |

## Failed or errored runs

| Task | Round | Arm | Passed | Stop reason | Detail |
| :--- | :---: | :--- | :---: | :--- | :--- |
| `ledger-report` | 1 | spawn | false | completed | REPORT.md is missing required details: daysOverdue term; full period difference when disabled |
| `ledger-report` | 1 | subzero | false | completed | REPORT.md is missing required details: full period difference when disabled |
| `ledger-report` | 2 | spawn | false | completed | REPORT.md is missing required details: full period difference when disabled |
| `ledger-report` | 3 | spawn | false | completed | REPORT.md is missing required details: full period difference when disabled |
