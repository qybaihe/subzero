<div align="center">

<img src="../assets/logo.svg" alt="Subzero logo" width="96" />

# Subzero

**水面之上从容对话，水面之下零负担执行。**
面向 DeepSeek Harness、Pi、Kimi Code 与 OpenAI Codex 的极简单 Shell 子代理，基于同一套 TypeScript 核心。

**94.4% 通过率 · 输入 Token 减少 83% · 成本降低 58%**
<sub>基于 Kimi K3.1 Pro、36 次真实子代理运行实测。<a href="#-基准测试">查看基准测试 ↓</a></sub>

  <a href="https://github.com/qybaihe/subzero/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/qybaihe/subzero/ci.yml?branch=main&style=for-the-badge&label=CI" /></a>
  <a href="#-一行命令安装并启动"><img alt="支持宿主" src="https://img.shields.io/badge/支持宿主-DSH_·_Pi_·_Kimi_·_Codex-0ea5e9?style=for-the-badge" /></a>
  <a href="#-基准测试"><img alt="实测数据" src="https://img.shields.io/badge/Kimi_K3.1_Pro--83%25_输入Token-2563eb?style=for-the-badge" /></a>
  <a href="../../LICENSE"><img alt="开源协议" src="https://img.shields.io/badge/开源协议-MIT-38bdf8?style=for-the-badge" /></a>

</div>

[English](../../README.md) · **简体中文** · [繁體中文](README_zh-TW.md) · [日本語](README_ja.md) · [한국어](README_ko.md) · [Türkçe](README_tr.md) · [Русский](README_ru.md) · [Tiếng Việt](README_vi.md) · [ไทย](README_th.md) · [Deutsch](README_de.md) · [Español](README_es.md) · [Français](README_fr.md) · [Українська](README_uk.md) · [Polski](README_pl.md) · [Português (Brasil)](README_pt-BR.md) · [العربية](README_ar.md) · [فارسی](README_fa.md) · [Bahasa Indonesia](README_id.md) · [Italiano](README_it.md) · [Ελληνικά](README_el.md) · [മലയാളം](README_ml.md) · [Roman Urdu](README_ur-Latn.md) · [Română](README_ro.md)

<p align="center">
  <img src="../assets/subzero-banner.svg" alt="Subzero banner" width="100%" />
</p>

**Subzero** 在水面处将编码代理一分为二。水面之上，主代理保留原有的全部工具、提问与审批；水面之下，被委派的子代理仅凭一个受沙箱约束的 Shell 无人值守运行，自主修剪 `transcript.json` 上下文，并在每轮回报 `[harness]` 实时用量，全部驱动自同一套 TypeScript 核心（`@subzero/core`）。

- **主代理保持交互。** 你的日常对话方式不会发生任何改变。
- **子代理只有一个工具。** `bash(command, timeout_s, description)`，超时时间由模型自行决定。
- **子代理自行编辑上下文。** 每个子代理通过 Shell 命令修剪自己的 `transcript.json`。
- **每轮显示计量表。** `[harness] turn N | context C | total in I (cached K) out O | $D | M min elapsed`。
- **保留宿主沙箱。** 自动继承 DSH `ctx.shell` 与 Codex Seatbelt/Landlock。

> [!NOTE]
> Subzero 搭配前沿模型时效果最佳。对于较小的模型，默认的 `auto` 策略会保留宿主原生的子代理。

---

## 🚀 一行命令安装并启动

需要 Node.js `>=22.19.0`。请在下方选择你的编码代理。

### DeepSeek Harness

**桌面端 / Web 应用：** 打开 **Plugins → Add plugin**，粘贴以下 URL，然后点击 **Install**：

```text
https://github.com/qybaihe/subzero/releases/latest/download/subzero-dsh.tgz
```

**或者通过 CLI 一行命令安装：**

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- dsh
```

**启动：** 打开 DeepSeek Harness（或运行 `dsh web`），开启一个**新会话**，让代理将任务委派给 `subagent_freehand`。

### Pi

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- pi
```

**启动：** 运行 `pi`。让它使用 `subagent` 处理任务，并在 TUI 中按 `Ctrl+O` 展开子代理卡片。

### Kimi Code

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- kimi
```

**启动：** 运行 `kimi`（或在已打开的会话中输入 `/reload`）。在环境变量中设置 `SUBZERO_API_KEY`（或 `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `DEEPSEEK_API_KEY` / `MOONSHOT_API_KEY`）。内置的 `Agent` 调用会自动路由到 `mcp__subzero__delegate`。

### OpenAI Codex

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- codex
```

**启动：** 运行 `codex`，打开一次 `/hooks`，批准 Subzero 的 `SessionStart` 钩子。然后让 Codex 使用 `mcp__subzero__delegate` 委派任务。系统会自动检测你的项目目录。

### 然后向你的代理发出指令

```text
把修复失败测试的任务委派给一个子代理。把测试命令交给它，并要求它在交接结果中列出修改过的文件和测试输出。
```

---

## 🧠 工作原理

Subzero 在水面处将人机交互与无人值守执行清晰分开。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/subzero-architecture-zh-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="../assets/subzero-architecture-zh-light.svg" />
    <img src="../assets/subzero-architecture-zh-light.svg" alt="Subzero 水线分层架构图：水面之上保留交互式主代理，水面之下运行极简单 Shell 子代理循环" width="100%" />
  </picture>
</p>

### 核心设计原理

1. **水面分界。** 主代理需要丰富的工具、确认弹窗与计划流程，因为屏幕前有你在实时引导；而被委派的子代理拿到的是边界明确的任务说明并无人值守运行，此时人类交互脚手架只会变成多余的轮次与 Token 开销。
2. **单一可组合工具（`bash`）。** 用单一的 `bash(command, timeout_s, description)` 替代 30 多个细粒度工具，可将每轮静态前缀从约 6,500 Token 压缩到约 505 Token，同时让前沿模型在一轮内合并检查、修改与测试，并按需指定 1 至 86,400 秒的命令超时。
3. **模型自主编辑工作记忆。** 摒弃容易丢失细节的阈值压缩器，每个子代理独占一份隔离的 `transcript.json`，可在子任务边界主动裁剪冗长的构建日志。非法 JSON 或断裂的工具调用配对会在本地拦截，HTTP 400 错误则自动回滚至上一次被接受的快照。
4. **实时成本感知与能力路由。** 每轮追加 `[harness] turn N | context C | total in I (cached K) out O | $D | M min elapsed`，让模型直接看见上下文膨胀并决定何时修剪。较小的模型依然需要结构化护栏，因此默认 `auto` 策略会自动将其路由回宿主原生的子代理。

| 宿主 | 工具名称 | 你将看到 |
| :--- | :--- | :--- |
| DeepSeek Harness | `subagent_freehand` | 带有最终 `[harness]` 计量表的子代理结果 |
| Pi | `subagent` | 原生 TUI 卡片，实时显示状态、成本及 `Ctrl+O` 详情 |
| Kimi Code | `mcp__subzero__delegate` | `subzero: delegate` 工具行（`Agent` 调用已重路由） |
| OpenAI Codex | `mcp__subzero__delegate` | `codex sandbox` 内的原生 MCP 调用 |

---

## 📊 基准测试

### 1. 真实计量运行（Kimi K3.1 Pro）

在 DeepSeek Harness `0.2.2-rc.5` 内基于 `kth/kimi-k3.1-pro`（`reasoningEffort: high`）进行了 36 次真实子代理运行：6 个编码/调研任务 × 3 轮交替测试 × 2 个方案组。两组收到的任务提示词逐字节完全相同。原始数据与脚本位于 [`bench/`](../../bench/README.md)。

| 指标（每组 18 次运行） | 原生 `spawn` | Subzero | 变化 |
| :--- | ---: | ---: | ---: |
| **验证器通过率** | 15/18 (83.3%) | **17/18 (94.4%)** | +2 次运行通过 |
| **平均输入 Token**（含缓存） | 122,563 | **21,144** | **-83%**（中位数 -85%） |
| **平均输出 Token** | 3,677 | **2,333** | **-37%** |
| **每任务平均成本**（按刊例价） | $0.0956 | **$0.0400** | **-58%** |
| **平均实际耗时** | 175.7s | **86.6s** | **-51%** |
| **每任务平均模型调用次数** | 9.3 | **3.6** | **-61%** |

| 任务 | 原生通过 | Subzero 通过 | 原生输入 Token | Subzero 输入 Token | 原生成本 | Subzero 成本 |
| :--- | :---: | :---: | ---: | ---: | ---: | ---: |
| `expr-parser` | 3/3 | 3/3 | 98,717 | **19,958** | $0.0705 | **$0.0370** |
| `csv-normalizer` | 3/3 | 3/3 | 104,732 | **12,116** | $0.0845 | **$0.0365** |
| `async-worker` | 3/3 | 3/3 | 240,464 | **44,150** | $0.1861 | **$0.0852** |
| `ledger-report` | 0/3 | **2/3** | 82,845 | **17,486** | $0.0712 | **$0.0348** |
| `log-triage` | 3/3 | 3/3 | 179,142 | **30,690** | $0.1369 | **$0.0418** |
| `slow-report` | 3/3 | 3/3 | 29,476 | **2,461** | $0.0245 | **$0.0048** |

### 2. 静态前缀开销（无模型调用）

每一轮在处理任何任务文本之前，都要先承担系统提示词与工具 Schema 的 Token 开销。这项估算不需要任何模型调用。

| 来源 | 每轮发送的工具数 | 静态提示词 + Schema | 约计 Token |
| :--- | :---: | :---: | ---: |
| DSH 原生子代理 | 34 | 经审计的 Harness 前缀（[来源](https://arxiv.org/abs/2612.02442)） | ~6,500 |
| **Subzero** | **1**（`bash`） | 208 词提示词（1,268 字符）+ 752 字符 Schema = **2,020 字符** | **~505** |

**局限性。** 基准测试 1 覆盖了 1 个模型和 1 个宿主上的 6 个自包含任务（输入 Token 范围：原生 24.7k 至 263.5k，Subzero 1.4k 至 96.7k）。`ledger-report` 的 4 次失败是因为子代理在聊天总结中提到了按比例计费的行为，但 `REPORT.md` 文件中遗漏了这一点；验证器在运行前已冻结。基准测试 2 是按约 4 字符/Token 进行的字符数估算，并非分词器实测值。

---

## 🔬 基于 FreeHand 研究

Subzero 的极简子代理循环建立在微软研究院 **FreeHand** 的研究成果之上。

- **论文：** [*The Bitter Lesson Comes to Agent Harnesses*](https://arxiv.org/abs/2612.02442)（`arXiv:2612.02442`）
- **官方仓库：** [`microsoft/FreeHand`](https://github.com/microsoft/FreeHand)（MIT 开源协议）

在 FreeHand 横跨 5 大基准、3 个前沿模型家族的评测中，将指令式提示词、细粒度工具集与自动摘要器精简为约 200 词的描述性提示词、可自定超时的 Shell、可编辑上下文以及用量计量表后，前沿模型平均准确率提升 **+5.1 pp**，成本降低 **49%**；而在较小的模型上则出现反转，第一方脚手架得分更高。

Subzero 将这一发现工程化为面向现有编码代理的多宿主 TypeScript 子代理核心（`@subzero/core`）。

| 对比维度 | [microsoft/FreeHand](https://github.com/microsoft/FreeHand) | Subzero |
| :--- | :--- | :--- |
| **定位** | 独立的单代理研究型 Harness（Python） | 面向多宿主的 TypeScript 子代理引擎（`@subzero/core`） |
| **对主代理的影响** | 替换整个交互式主循环 | 保持宿主主代理原封不动，仅接管委派子代理 |
| **上下文状态** | 单一本地上下文文件 | 按子代理隔离的 `transcript.json`，支持快照回滚 |
| **执行边界** | 无沙箱的本地 Shell | 继承宿主沙箱（DSH `ctx.shell`、Codex Seatbelt/Landlock） |
| **较小模型处理** | 所有模型共用同一循环 | 默认 `auto` 策略将低阶模型路由回宿主原生子代理 |

---

## ❓ 常见问题

<details>
<summary><strong>Subzero 会改变我的主代理吗？</strong></summary>
不会。你的主代理保留原有的工具、提示词和审批流程。Subzero 只处理委派给子代理的任务。
</details>

<details>
<summary><strong>它适用于较小的模型吗？</strong></summary>
较小的模型通常需要结构化的护栏。默认的 `auto` 策略会将低阶模型路由回宿主原生的子代理。你可以通过 `policy: { mode: "always" }` 覆盖此行为。
</details>

<details>
<summary><strong>对话记录存储在哪里？</strong></summary>
每个子代理都会写入宿主状态目录或系统临时目录下自己独立的隔离目录。Subzero 绝不会将会话文件写入你的代码仓库，也不发送任何遥测数据。
</details>

<details>
<summary><strong>我可以从源码安装吗？</strong></summary>
可以。克隆仓库，运行 `pnpm install && pnpm -r build`，然后参考 [`packages/dsh`](../../packages/dsh/README.md)、[`packages/pi`](../../packages/pi/README.md)、[`packages/kimi`](../../packages/kimi/README.md) 或 [`packages/codex`](../../packages/codex/README.md) 中对应宿主的指南。
</details>

---

## 📚 链接与致谢

- [基准测试方法与原始结果](../../bench/README.md)
- [贡献指南](../../CONTRIBUTING.md) · [更新日志](../../CHANGELOG.md)
- 研究基础：[microsoft/FreeHand](https://github.com/microsoft/FreeHand) · [*The Bitter Lesson Comes to Agent Harnesses*](https://arxiv.org/abs/2612.02442)
- [@qybaihe](https://github.com/qybaihe) 的更多项目：[BLA](https://github.com/qybaihe/bla) · [BotArk](https://github.com/qybaihe/botark) · [mu (μ)](https://github.com/qybaihe/mu)
- 友情社区：[LINUX DO](https://linux.do/)

## 📄 开源协议

[MIT](../../LICENSE)

## Star 历史

<a href="https://www.star-history.com/?repos=qybaihe%2Fsubzero&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
   <img alt="Star history chart for qybaihe/subzero" src="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
 </picture>
</a>
