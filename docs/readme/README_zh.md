<div align="center">

<img src="../assets/logo.svg" alt="Subzero logo" width="96" />

# Subzero

**主代理保持完整交互，子代理极致精简执行。**
面向 DeepSeek Harness、Pi、Kimi Code、OpenAI Codex 与任意 MCP 客户端的即插即用单 Shell 子代理引擎，共用一套 TypeScript 核心。

**94.4% 通过率 · 输入 Token 减少 83% · 成本降低 58% · 平均 3.6 次模型调用/任务**
<sub>基于 DeepSeek Harness 内 Kimi K3.1 Pro 的 36 次真实子代理运行实测。<a href="#基准测试">查看基准测试</a></sub>

  <a href="https://github.com/qybaihe/subzero/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/qybaihe/subzero/ci.yml?branch=main&style=for-the-badge&label=CI" /></a>
  <a href="#快速开始"><img alt="支持宿主" src="https://img.shields.io/badge/支持宿主-DSH_·_Pi_·_Kimi_·_Codex_·_MCP-0ea5e9?style=for-the-badge" /></a>
  <a href="#基准测试"><img alt="实测数据" src="https://img.shields.io/badge/Kimi_K3.1_Pro--83%25_输入Token-2563eb?style=for-the-badge" /></a>
  <a href="../../LICENSE"><img alt="开源协议" src="https://img.shields.io/badge/开源协议-MIT-38bdf8?style=for-the-badge" /></a>

</div>

[English](../../README.md) · **简体中文** · [繁體中文](README_zh-TW.md) · [日本語](README_ja.md) · [한국어](README_ko.md) · [Türkçe](README_tr.md) · [Русский](README_ru.md) · [Tiếng Việt](README_vi.md) · [ไทย](README_th.md) · [Deutsch](README_de.md) · [Español](README_es.md) · [Français](README_fr.md) · [Українська](README_uk.md) · [Polski](README_pl.md) · [Português (Brasil)](README_pt-BR.md) · [العربية](README_ar.md) · [فارسی](README_fa.md) · [Bahasa Indonesia](README_id.md) · [Italiano](README_it.md) · [Ελληνικά](README_el.md) · [മലയാളം](README_ml.md) · [Roman Urdu](README_ur-Latn.md) · [Română](README_ro.md)

<p align="center">
  <img src="../assets/subzero-banner.svg" alt="Subzero banner" width="100%" />
</p>

## 为什么需要 Subzero

主流编码代理每轮请求都会携带 30 多个工具 Schema、审批提示和分步规划规则。这套设计适合人类实时引导的主会话；但当主代理把边界清晰的子任务委派给无人值守的子代理时，这些交互规则每轮固定消耗约 6,500 个静态前缀 Token，还会诱导模型拆成大量细碎的单文件工具调用。

Subzero 保持主代理原封不动，仅把委派出去的子代理切换到 `@subzero/core` 极简执行循环：

- **约 217 词系统提示词 + 1 个工具（约 `520` 个静态 Token）。** 子代理只拥有 `bash(command, timeout_s, description)`，由模型自主指定 `1` 至 `86400` 秒超时（默认 `120` 秒），一轮即可串联检索、修改与测试。
- **模型自主修剪工作记忆。** 每个子代理在仓库外部独占一份 `transcript.json`，可在子任务边界主动清理冗长的构建日志，并支持单轮多次工具调用间的实时同步。本地自动拦截非法 JSON 与断裂的工具配对；若触发服务端 HTTP 400，则立即回滚至 `transcript.last_good.json` 快照。
- **并行扇出与 Git Worktree 写隔离。** Pi 与 MCP 均支持 `tasks` 批量并行调度（最多 8 个子任务，信号量限流默认 4 并发）以及可选的 `isolation: "worktree"` 模式，让并发子代理在独立临时检出中修改代码并导出 `changes.patch`，彻底消除同目录写冲突。
- **轮次、成本与墙钟三重硬预算。** 每轮自动追加 `[harness] turn N | context C | total in I (cached K) out O | $D | M min elapsed`，配合 `max_turns`、`max_cost_usd` 与 `max_duration_s` 硬上限防止失控循环。
- **继承宿主沙箱与敏感变量清洗。** DeepSeek Harness 继承 `ctx.shell` 与 `ctx.sandboxPolicy`；Codex 运行于 `codex sandbox --permission-profile :workspace` 内；Pi、MCP、Kimi 与 Codex 默认自动剥离子进程环境中的 API Key 与数据库连接串。
- **按模型能力自动分流（`auto` 策略）。** 前沿推理模型进入 Subzero 极简循环；中小模型自动退回宿主原生子代理。

---

## 宿主能力总览

| 宿主 / 包 | 暴露工具名 | 并行调度与写隔离 | 沙箱与环境隔离 | 低阶模型回退（`auto`） |
| :--- | :--- | :--- | :--- | :--- |
| **DeepSeek Harness**（[`@subzero/dsh`](../../packages/dsh/README.md)） | `subagent_freehand`（或接管默认 `subagent`） | 宿主管理 | 继承 `ctx.shell` + `ctx.sandboxPolicy` | 自动回退至原生 `spawn` |
| **Pi**（[`@subzero/pi`](../../packages/pi/README.md)） | `subagent`（冲突时退回 `freehand_subagent`） | `tasks` 数组（最多 8 任务、4 并发）+ `isolation: "worktree"` | 敏感变量清洗 + 进程组清理 | 通过 `policy` / `SUBZERO_POLICY` 配置 |
| **Kimi Code**（[`@subzero/kimi`](../../packages/kimi/README.md)） | `mcp__subzero__delegate`（自动重路由 `Agent`） | `tasks` 数组 + 信号量限流 + `isolation: "worktree"` | 敏感变量清洗 + 进程组清理 | `PreToolUse` 能力分级直通原生 `Agent` |
| **OpenAI Codex**（[`@subzero/codex`](../../packages/codex/README.md)） | `mcp__subzero__delegate` | `tasks` 数组 + 信号量限流 + `isolation: "worktree"` | `codex sandbox :workspace` + 敏感变量清洗 | 返回提示引导改用 `spawn_agent` |
| **通用 MCP 客户端**（[`@subzero/mcp`](../../packages/mcp/README.md)） | `delegate`（stdio + `notifications/progress`） | `tasks` 数组 + 信号量限流 + `isolation: "worktree"` | 敏感变量清洗 + 进程组清理 | 返回明确回退指引（`SUBZERO_POLICY=always` 可强制开启） |

---

## 快速开始

要求 Node.js `>=22.19.0`。选择你正在使用的宿主安装。

### DeepSeek Harness

桌面端或 Web 端打开 **Plugins -> Add plugin**，粘贴以下地址并点击 **Install**：

```text
https://github.com/qybaihe/subzero/releases/latest/download/subzero-dsh.tgz
```

或使用命令行安装：

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- dsh
```

新建会话后即可让代理调用 `subagent_freehand`（如需直接替换默认 `subagent` 工具，请参考 [`packages/dsh`](../../packages/dsh/README.md)）。

### Pi

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- pi
```

运行 `pi`，即可通过 `subagent` 发起单任务或最多 8 路并行子任务（可开启 `isolation: "worktree"`）。在 TUI 中按 `Ctrl+O` 可展开查看每个子代理的实时命令、提示词、Markdown 交接报告和 `[harness]` 计量表。

### Kimi Code

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- kimi
```

在环境中配置 API Key（`SUBZERO_API_KEY`、`OPENAI_API_KEY`、`ANTHROPIC_API_KEY`、`DEEPSEEK_API_KEY` 或 `MOONSHOT_API_KEY`），然后运行 `kimi`（或在当前会话执行 `/reload`）。一键脚本默认启用 `--route-agent`，前沿模型的 `Agent` / `AgentSwarm` 调用会自动重路由至 `mcp__subzero__delegate`，低阶模型则直接放行给原生 `Agent`。

### OpenAI Codex

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- codex
```

配置 `OPENAI_API_KEY`、`ANTHROPIC_API_KEY` 或 `SUBZERO_API_KEY`（Subzero 不读取 `~/.codex/auth.json` 中的 ChatGPT OAuth 令牌）。启动 `codex`，在 `/hooks` 中批准一次 Subzero 的 `SessionStart` 钩子以自动识别项目目录，随后即可通过 `mcp__subzero__delegate` 委派任务。如需拦截原生 `spawn_agent`，可额外设置 `SUBZERO_REDIRECT_NATIVE=1`。

### 试一试提示词

```text
把修复失败测试的任务委派给一个子代理。把准确的测试命令交给它，并要求它在交接结果中列出修改过的文件、验证输出以及剩余风险。
```

---

## 循环生命周期与工作原理

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/subzero-architecture-zh-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="../assets/subzero-architecture-zh-light.svg" />
    <img src="../assets/subzero-architecture-zh-light.svg" alt="Subzero 架构图：上方保留交互式主代理，下方运行单 Shell Subzero 子代理循环" width="100%" />
  </picture>
</p>

每次委派都在 `@subzero/core` 内启动一个完全隔离的状态循环：

1. **能力路由与工作区准备。** `decidePolicy(route, policy)` 检查模型白名单、黑名单与内置能力分级；低阶模型以 `0` 次调用直接返回 `bypassed_policy`。当指定 `isolation: "worktree"` 时自动创建独立 Git worktree，并顺带清理超过 7 天的过期临时会话目录。
2. **轮前上下文校验。** 调用模型前校验 `transcript.json` 的 SHA-256。若子代理修改了上下文文件，先在本地校验 JSON 结构与 `tool_call`/`tool_result` 配对完整性。
3. **弹性模型请求与 400 自动回滚。** 发送极简系统提示词、当前对话项与唯一的 `bash` 工具定义，内置针对瞬态 HTTP `429`/`5xx` 的指数退避重试与 SSE 流空闲超时保护。若未确认的上下文编辑被接口以 HTTP `400` 拒绝，立即恢复 `transcript.last_good.json` 并附带错误说明重试本轮。
4. **受控 Shell 执行与输出落盘。** 按模型指定的 `timeout_s`（受剩余 `maxDurationS` 墙钟预算约束）执行命令；完整输出落盘至 `<sessionDir>/log/outputs/t001_c1.txt`，超过 `40,000` 字符的内联输出从中间截断并附上完整文件路径。
5. **轮中同步、进度推送与计量结算。** 单轮多次工具调用间实时同步 `transcript.json`，追加 `[harness]` 用量行，推送 MCP 实时进度通知，核对 `max_turns` / `max_cost_usd` / `max_duration_s` 预算，并在修改过独立 worktree 时自动生成 `changes.patch`。

---

## 配置速查表

| 环境变量 / 参数 | 默认值 | 作用说明 |
| :--- | :--- | :--- |
| `SUBZERO_MODEL` | 宿主 / 前沿默认模型 | 默认子代理模型 ID（Codex 与 Pi 支持 `provider/id`）。 |
| `SUBZERO_PROVIDER` | 自动推断 | `openai-responses`、`openai-chat` 或 `anthropic`。 |
| `SUBZERO_API_BASE` | 供应商默认地址 | 自定义 OpenAI 兼容网关或 Anthropic 接口地址。 |
| `SUBZERO_API_KEY` | 各供应商 Key 变量 | 独立 MCP、Kimi 与 Codex 子代理使用的 API Key。 |
| `SUBZERO_POLICY` | `auto` | `auto`（前沿模型走 Subzero，低阶模型旁路）、`always` 或 `never`。 |
| `SUBZERO_MAX_CONCURRENCY` | `4` | 单个 MCP 进程或 Pi 并行批次的最大并发子代理数（`1` 至 `32`）。 |
| `SUBZERO_MAX_RETRIES` | `2` | 遇到瞬态 HTTP `408`/`429`/`5xx` 或网络抖动时的自动重试次数（`0` 至 `10`）。 |
| `SUBZERO_STREAM_IDLE_TIMEOUT_MS` | `300000` | SSE 流分块间的最大空闲等待毫秒数（默认 `5` 分钟）。 |
| `SUBZERO_BASH_INHERIT_SECRETS` | `0` | 设为 `1` 时允许子代理 Shell 继承 `*_KEY`、`*_TOKEN`、`DATABASE_URL` 等敏感变量。 |
| `isolation` | `"shared"` | `"shared"`（共享当前目录）或 `"worktree"`（独立 Git worktree + 自动生成 `changes.patch`）。 |
| `max_turns` / `maxTurns` | `1000` | 单次子代理运行的最大模型轮次上限。 |
| `max_cost_usd` / `maxCostUsd` | 未设置 | 单次子代理运行的美元成本硬上限（需已知模型单价）。 |
| `max_duration_s` / `maxDurationS` | 未设置 | 单次子代理运行的总墙钟秒数硬上限（`1` 至 `86400`）。 |

---

## 基准测试

### 1. 受控端到端实测（Kimi K3.1 Pro）

在 `dsh --profile headless`（`0.2.2-rc.5`）内使用 `kth/kimi-k3.1-pro`（`reasoningEffort: high`）完成 36 次真实子代理运行：6 个编码/排查任务 x 3 轮正反交替顺序 x 2 个实验组。通过钩子直接向 `ctx.subagents.startActivation` 传入逐字节一致的 `prompt.md`，排除主代理改写提示词的干扰，并由工作区外的确定性脚本 `verify.mjs` 判分。复现脚本与原始记录位于 [`bench/`](../../bench/README.md)。

| 指标（每组 18 次运行） | 原生 `spawn` | Subzero | 变化 |
| :--- | ---: | ---: | ---: |
| **验证器通过率** | 15/18 (83.3%) | **17/18 (94.4%)** | +2 次通过 |
| **平均总输入 Token**（含缓存） | 122,563 | **21,144** | **-83%**（中位数 -85%） |
| **平均未命中缓存输入 Token** | 19,075 | **6,920** | **-64%** |
| **平均输出 Token** | 3,677 | **2,333** | **-37%** |
| **每任务平均成本**（按刊例价） | $0.0956 | **$0.0400** | **-58%** |
| **平均耗时**（中位数 p50） | 175.7s（83.4s） | **86.6s（62.8s）** | **-51%**（p50 -25%） |
| **每任务平均模型调用次数** | 9.3 | **3.6** | **-61%** |

| 任务 | 原生通过 | Subzero 通过 | 原生输入 Token | Subzero 输入 Token | 原生成本 | Subzero 成本 |
| :--- | :---: | :---: | ---: | ---: | ---: | ---: |
| `expr-parser` | 3/3 | 3/3 | 98,717 | **19,958** | $0.0705 | **$0.0370** |
| `csv-normalizer` | 3/3 | 3/3 | 104,732 | **12,116** | $0.0845 | **$0.0365** |
| `async-worker` | 3/3 | 3/3 | 240,464 | **44,150** | $0.1861 | **$0.0852** |
| `ledger-report` | 0/3 | **2/3** | 82,845 | **17,486** | $0.0712 | **$0.0348** |
| `log-triage` | 3/3 | 3/3 | 179,142 | **30,690** | $0.1369 | **$0.0418** |
| `slow-report` | 3/3 | 3/3 | 29,476 | **2,461** | $0.0245 | **$0.0048** |

### 2. 静态前缀开销（零模型调用）

| 子代理运行时 | 每轮发送工具数 | 静态提示词 + 工具 Schema | 约计 Token |
| :--- | :---: | :--- | ---: |
| DSH 原生 `spawn` | 34 | 经审计的完整前缀（[来源](https://arxiv.org/abs/2612.02442)） | ~6,500 |
| **Subzero** | **1**（`bash`） | 约 217 词提示词 + 单 `bash` Schema（约 2,080 字符） | **~520** |

**适用边界说明。** 实验覆盖单一前沿模型与单一宿主上的 6 个自包含任务（输入 Token 跨度：原生 `24.7k` 至 `263.5k`，Subzero `1.4k` 至 `96.7k`；原生组 `async-worker` 第 1 轮出现过一次 `1,388.5s` 长尾重试，因此表中同时列出均值 `-51%` 与中位数 `-25%`）。`ledger-report` 的 4 次未通过均因模型在最终聊天回复中写出了按比例计费结论，却漏写入目标文件 `REPORT.md`。静态前缀按每 4 个 UTF-8 字符约 1 Token 估算。

---

## 研究基础：FreeHand

Subzero 建立在微软研究院 **FreeHand** 的研究结论之上：

- **论文：** [*The Bitter Lesson Comes to Agent Harnesses*](https://arxiv.org/abs/2612.02442)（`arXiv:2612.02442`）
- **官方仓库：** [`microsoft/FreeHand`](https://github.com/microsoft/FreeHand)（MIT 开源协议）

在横跨 5 大基准、3 个前沿模型家族的评测中，FreeHand 将指令式提示词、30 多个细粒度工具与有损自动摘要器精简为约 200 词描述性提示词、可自定超时的 Shell、可编辑上下文以及用量计量表，使前沿模型平均准确率提升 **+5.1 pp**、成本降低 **49%**；而在较小模型上，保留结构化护栏的第一方运行时得分更高。

| 对比维度 | [microsoft/FreeHand](https://github.com/microsoft/FreeHand) | Subzero |
| :--- | :--- | :--- |
| **定位** | 独立的单代理研究型原型（Python） | 面向多宿主的生产级 TypeScript 子代理引擎（`@subzero/core`） |
| **主代理交互** | 替换整个交互式会话循环 | 保持宿主主代理原封不动，仅接管委派子代理 |
| **上下文状态** | 单一本地上下文文件 | 按子代理隔离的 `transcript.json`，支持配对校验、多调用同步与 HTTP 400 快照回滚 |
| **并行调度** | 单进程串行 | 信号量并发池控制 + 可选 `isolation: "worktree"` 隔离与补丁导出 |
| **执行边界** | 无沙箱的本地 Shell | 继承宿主沙箱（DSH `ctx.shell`、Codex `sandbox :workspace`）+ 敏感环境变量清洗 |
| **较小模型处理** | 所有模型共用同一循环 | 默认 `auto` 策略将低阶模型路由回宿主原生子代理 |

---

## 仓库结构与本地开发

```bash
git clone https://github.com/qybaihe/subzero.git
cd subzero
pnpm install
pnpm -r build
pnpm -r typecheck && pnpm -r test
```

- [`packages/core`](../../packages/core/README.md)：零宿主依赖的 FreeHand 循环、上下文存储与回滚、信号量并发池、Git worktree 隔离、7 天过期会话清理、能力分级策略及计量器。
- [`packages/dsh`](../../packages/dsh/README.md)：DeepSeek Harness 插件（`SubagentProvider` 与 `subagent_freehand`）。
- [`packages/pi`](../../packages/pi/README.md)：Pi 原生扩展，支持单任务与最多 8 任务并行调度（4 并发上限）、worktree 写隔离及原生 TUI 卡片。
- [`packages/mcp`](../../packages/mcp/README.md)：独立 stdio MCP 服务端，支持单任务与批量 `tasks`、瞬态 HTTP 自动重试、SSE 流空闲超时、`notifications/progress` 实时通知，兼容 OpenAI Responses/Chat 与 Anthropic 协议。
- [`packages/kimi`](../../packages/kimi/README.md)：Kimi Code 插件包、原子文件锁安装器与感知模型能力的 `PreToolUse` 自动重路由钩子。
- [`packages/codex`](../../packages/codex/README.md)：OpenAI Codex 插件，集成 `codex sandbox :workspace` 与基于父进程链的工作目录自动解析。

---

## 常见问题

<details>
<summary><strong>Subzero 会改变我的主代理吗？</strong></summary>
不会。你的主代理保留原有的工具、提示词和审批流程。Subzero 只处理委派给子代理的任务。
</details>

<details>
<summary><strong>使用较小或廉价模型时会发生什么？</strong></summary>
默认 <code>auto</code> 策略下，低阶模型（如 <code>gpt-5-mini</code>、<code>claude-sonnet-4-5</code>、<code>claude-haiku-4-5</code>、<code>deepseek-chat</code>、<code>kimi-k2</code>）会自动绕过 Subzero，交由宿主原生的带护栏子代理处理。如需在所有模型上强制使用 Subzero，可设置 <code>SUBZERO_POLICY=always</code> 或 <code>policy: { mode: "always" }</code>。
</details>

<details>
<summary><strong>并行子代理如何避免互相覆盖代码？</strong></summary>
在 Pi 或 MCP/Codex/Kimi 调用中传入 <code>isolation: "worktree"</code>。每个子代理会在独立的临时 Git worktree 中运行：未产生改动的 worktree 退出时自动销毁；产生改动的 worktree 会自动生成包含二进制与新增文件的补丁（<code>changes.patch</code>）并向主代理返回改动文件清单。
</details>

<details>
<summary><strong>对话记录和命令输出存储在哪里？</strong></summary>
每个子代理写入宿主状态目录（<code>~/.pi/agent/subzero/sessions/</code>）或系统临时目录（<code>os.tmpdir()/subzero-*</code>）下独立的 UUID 目录，超过 7 天的旧目录会自动回收。Subzero 绝不会向代码仓库写入会话文件，也不发送任何遥测数据。
</details>

---

## 链接与致谢

- [基准测试方法与原始数据](../../bench/README.md) · [贡献指南](../../CONTRIBUTING.md) · [更新日志](../../CHANGELOG.md)
- 研究基础：[microsoft/FreeHand](https://github.com/microsoft/FreeHand) · [*The Bitter Lesson Comes to Agent Harnesses*](https://arxiv.org/abs/2612.02442)
- [@qybaihe](https://github.com/qybaihe) 的更多项目：[BLA](https://github.com/qybaihe/bla) · [BotArk](https://github.com/qybaihe/botark) · [mu (μ)](https://github.com/qybaihe/mu)
- 友情社区：[LINUX DO](https://linux.do/)

## 开源协议

[MIT](../../LICENSE)

## Star 历史

<a href="https://www.star-history.com/?repos=qybaihe%2Fsubzero&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
   <img alt="Star history chart for qybaihe/subzero" src="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
 </picture>
</a>
