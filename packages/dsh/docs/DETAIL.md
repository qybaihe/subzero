# Subzero

**Calm above the surface. Zero-bloat subagents below.**

Subzero adds `subagent_freehand` to DeepSeek Harness so delegated coding, debugging, and research tasks run unattended on a minimal single-shell TypeScript engine (`@subzero/core`) while your main agent keeps its full tools, approvals, and workflow.

![Subzero waterline architecture](preview.svg)

## Measured performance (Kimi K3.1 Pro, 36 real runs)

| Metric | Native `spawn` | Subzero | Delta |
| :--- | ---: | ---: | ---: |
| Verifier pass rate | 15/18 (83.3%) | **17/18 (94.4%)** | +2 runs |
| Mean input tokens | 122,563 | **21,144** | **-83%** |
| Mean cost per task | $0.0956 | **$0.0400** | **-58%** |
| Mean wall time | 175.7s | **86.6s** | **-51%** |

## What it adds

- **Single sandboxed shell (`bash`)**: inherits your session's `sandboxPolicy` with model-chosen command timeouts (1 to 86,400 s).
- **Self-pruning working memory**: isolated per-child `transcript.json` with SHA-256 edit detection, pair validation, and HTTP 400 snapshot rollback.
- **Live usage meter**: appends `[harness]` turn, context, token, cost, and elapsed time on every turn.
- **Capability-aware routing**: frontier models run Subzero; lower-tier models automatically fall back to `spawn` under the default `auto` policy.

## Quick start

Start a new session and ask your agent:

```text
Delegate fixing the failing tests to subagent_freehand. Pass the test command and ask for a concise handoff with changed files and test output.
```
