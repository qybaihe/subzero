<div align="center">

[English](../../README.md) · **简体中文**

<br />

<img src="../assets/logo.svg" alt="Subzero Logo" width="88" />

# Subzero: Free-Hand Subagents

### **主代理保留人类交互，子代理彻底放手去干。**

**为 DeepSeek Harness、Pi、Kimi Code 与 OpenAI Codex 打造的开源极简子代理插件套件。共享自研 TypeScript 核心（`@subzero/core`），把微软研究院 FreeHand 论文的「Shell + 自管记忆 + 计量表」理念带入无人值守的子代理层。**

**Kimi K3.1 Pro 实测：通过率 94.4%（原生 83.3%）· 输入 Token 减少 83% · 成本降低 58%**

<sub>基于 DeepSeek Harness 内 36 次真实子代理运行（6 个任务 × 3 轮 × 2 组）。支持 4 大宿主 · 1 套自研 TypeScript 核心 · 256 项测试。</sub>

[![CI](https://img.shields.io/github/actions/workflow/status/qybaihe/subzero/ci.yml?branch=main&style=for-the-badge&label=CI)](https://github.com/qybaihe/subzero/actions/workflows/ci.yml)
[![Harnesses](https://img.shields.io/badge/支持宿主-DSH_·_Pi_·_Kimi_·_Codex-0ea5e9?style=for-the-badge)](#宿主支持矩阵)
[![Core](https://img.shields.io/badge/核心引擎-TypeScript_%2F_@subzero%2Fcore-2563eb?style=for-the-badge&logo=typescript&logoColor=white)](../../packages/core)
[![MIT License](https://img.shields.io/badge/开源协议-MIT-38bdf8?style=for-the-badge)](../../LICENSE)

**[⚡ 快速开始](#-快速开始) · [🧠 工作原理](#-工作原理只把自由还给子代理) · [🔬 证据与边界](#-证据分层与诚实边界) · [🛡️ 宿主矩阵](#宿主支持矩阵) · [❓ 常见问题](#-常见问题-faq)**

</div>

---

> [!IMPORTANT]
> **适用边界：** Subzero 只改造**无人值守的子代理**。子代理在运行过程中不会停下来向你提问或请求审批。请将它用于边界清晰的任务与前沿模型，并在处理不可信仓库时保留宿主沙箱或容器隔离。

## 判断 Subzero 是否适合你的工作流

当你使用前沿模型（如 GPT-6 Astra、Claude Opus 5.5、Gemini 4 Carbon、DeepSeek V4 Pro、Kimi K3），经常让主代理派生子代理去修 Bug、写测试或做代码调研，并且受够了子代理在繁琐流程、固定超时和臃肿上下文上空转时，Subzero 适合你。

不要用 Subzero 替换你的主交互代理。主代理需要对话、确认计划和权限审批。对于中小模型，FreeHand 论文证明结构化的预设脚手架仍然优于极简循环，因此 Subzero 默认的 `auto` 策略会让低阶模型自动回退到宿主原生子代理。

<table>
<tr>
<td width="33%" valign="top">

### 🔴 传统子代理的包袱
子代理继承 10 到 34 个工具 Schema、数千词行为规范、固定命令超时和阈值自动压缩。一次 30 秒的硬超时，可能把本该同步等待的长任务变成数百次轮询调用。

</td>
<td width="33%" valign="top">

### ❄️ 接入 Subzero 后
主代理下发清晰的任务说明。子代理只有一个 `bash(command, timeout_s, description)` 工具，用 shell 命令自行修剪 `transcript.json`，并在每轮看到精确的上下文、Token 与成本计量。

</td>
<td width="33%" valign="top">

### 🛡️ 安全边界由宿主保证
不在提示词里写安全说教。执行边界由宿主沙箱（DSH `ctx.shell`、Codex Seatbelt/Landlock）、环境变量密钥脱敏和按子代理隔离的会话目录强制保证。

</td>
</tr>
</table>

---

## ⚡ 快速开始

环境要求：Node.js `>=22.19.0` 与 `pnpm`。

1. 克隆仓库并构建所有包：

```bash
git clone https://github.com/qybaihe/subzero.git
cd subzero
pnpm install
pnpm -r build
```

2. 按你使用的宿主安装对应插件：

### DeepSeek Harness
在 DeepSeek Harness 中打开 **Plugins → Add plugin**，选择 `/absolute/path/to/subzero/packages/dsh` 目录安装，并新建一个会话。

如果希望默认的 `subagent` 工具也走 Subzero，在 **Settings → Agent presets → standard** 中将 `tool-subagent` 行的配置改为 `provider: subzero`。详见 [`packages/dsh/README.md`](../../packages/dsh/README.md)。

### Pi
```bash
pi install /absolute/path/to/subzero/packages/pi
```
启动 `pi` 后即可使用 `subagent` 工具。在 Pi TUI 中按 `Ctrl+O` 可展开子代理的任务、输出与 `[harness]` 计量行。详见 [`packages/pi/README.md`](../../packages/pi/README.md)。

### Kimi Code
```bash
node /absolute/path/to/subzero/packages/kimi/scripts/install.mjs --route-agent
```
重启 Kimi Code 或执行 `/reload`。内置的 `Agent` 和 `AgentSwarm` 调用会被自动路由到运行在 `@subzero/core` 上的 `mcp__subzero__delegate`。请在环境变量中配置 `SUBZERO_API_KEY` 或对应厂商（`OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `DEEPSEEK_API_KEY` / `MOONSHOT_API_KEY`）的密钥。详见 [`packages/kimi/README.md`](../../packages/kimi/README.md)。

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
在 Codex TUI 中打开 `/hooks` 菜单并信任 Subzero 的 `SessionStart` 钩子，`delegate` 即可自动识别当前项目目录，无需手动传 `workdir`。详见 [`packages/codex/README.md`](../../packages/codex/README.md)。

### 然后直接对你的 Agent 说

```text
把修复失败单元测试的任务委派给子代理。告诉它测试命令和预期行为，让它返回修改过的文件列表和测试输出。
```

---

## 🧠 工作原理：只把自由还给子代理

微软研究院的 [FreeHand 论文](https://arxiv.org/abs/2612.02442) 指出，传统 Agent Harness 在模型看到任务之前就替它做好了大量决定。这些预设对弱模型是拐杖，对前沿模型则是牢笼。

Subzero 通过一套共享的 [`@subzero/core`](../../packages/core) 引擎，将这一理念精准应用到四个宿主的**子代理层**：

```mermaid
flowchart LR
  subgraph S1["阶段 1 · 主代理（保留交互）"]
    A["用户目标与权限审批"] --> B["宿主适配器\nDSH / Pi / Kimi / Codex"]
  end
  subgraph S2["阶段 2 · Subzero 子代理极简循环"]
    B --> C["约 200 词描述性 Prompt\n+ 单一 bash(command, timeout_s)"]
    C --> D["宿主 Shell / 沙箱\n返回 stdout, stderr 与退出码"]
    D --> E["可自编辑 transcript.json\n修剪历史或插入图片"]
    E --> F["[harness] 逐轮计量\n上下文 · 缓存 Token · 成本 · 耗时"]
    F --> C
  end
  subgraph S3["阶段 3 · 自主交接"]
    C --> G["不调用工具直接回复\n交付摘要 + 变更文件 + 验证结果"]
    G --> H["主代理继续推进"]
  end
```

| 四大核心支柱 | 技术机制 | 对无人值守子代理的实际价值 |
| :--- | :--- | :--- |
| **1. 纯描述性提示词** | 约 200 词，只描述循环机制、`bash` 工具、上下文文件和计量表，没有任何工作流清单或工具偏好规则。 | 消除程序化空转、误拒答，以及遇到障碍时停下来向「不存在的用户」索要输入。 |
| **2. 模型自定超时的 Shell** | 单一 `bash(command, timeout_s, description)` 工具，模型可在 1 到 86,400 秒间自设超时（默认 120 秒）。 | 长编译和科学计算同步等待完成，不再因固定 30 秒超时而陷入数百次日志轮询。 |
| **3. 可自编辑的工作记忆** | 每个子代理独占一份带 Schema 说明的 `transcript.json`。非法 JSON 或断裂的工具配对在本地拒绝；HTTP 400 自动回滚到编辑前快照。 | 长任务在子任务边界主动丢弃冗长日志，无需阈值摘要器即可降低累计输入 Token。 |
| **4. 逐轮计量与能力路由** | 每轮追加 `[harness] turn N \| context C \| total in I (cached K) out O \| $D \| M min elapsed`，并按模型能力档位路由。 | 模型看得见上下文的代价并自主决定何时修剪；低阶模型自动留在宿主原生子代理。 |

<div align="center">
<img src="../assets/subzero-overview.svg" alt="主代理委派任务给 Subzero 子代理及真实 Pi TUI 卡片展示" width="1100" />
</div>

---

## 🔬 证据分层与诚实边界

Subzero 将上游论文数据、本机真实宿主实测和对抗性自动化测试严格分层，绝不混淆估算与实测：

| 证据层级 | 执行内容 | 实测/论文结果 | 适用范围与局限 |
| :--- | :--- | :--- | :--- |
| **1. 上游 FreeHand 论文** ([arXiv:2612.02442](https://arxiv.org/abs/2612.02442)) | 微软研究院的单代理 FreeHand 循环，横跨 5 大基准、3 个前沿模型家族、11 个设定 | 比各模型第一方 Harness 平均分高 **+5.1 pp**、成本低 **49%**；比 DeepSeek Harness `0.2.2rc2` 平均高 **+5.8 pp**、成本低 **75%**（$3.23 vs $12.76）；比 Pi 均分更高（63.2% vs 59.3%）、成本低 **28%**（$3.23 vs $4.49）。 | 这是论文的**单代理**评测结果，不是 Subzero 子代理的计费对比实测。在 GPT-6 Sol、Claude Sonnet 5.5、DeepSeek V4.1 Flash 等低阶模型上，第一方 Harness 反而高出 5.1 到 6.7 pp。 |
| **2. 真实计费子代理对比实测** ([`bench/`](../../bench/README.md)) | 在 `dsh --profile headless` 中运行 **36 次真实 `kth/kimi-k3.1-pro`（`high`）子代理调用**：6 个编码/调研任务 × 3 轮交错顺序 × 2 组（原生 `spawn` vs `subzero`），逐字相同提示词，确定性脚本判分 | Subzero 通过率 **17/18 (94.4%) vs 原生 15/18 (83.3%)**；平均输入 Token 降低 **83%**（21.1k vs 122.6k）；平均成本降低 **58%**（$0.0400 vs $0.0956）；平均耗时缩短 **51%**（86.6s vs 175.7s）。6 个任务全部实现 Token 与成本双降。 | 当前为单模型（Kimi K3.1 Pro）、单宿主（DSH）、6 个自包含任务的研究（每组 18 次运行）。总输入 Token 波动范围：原生 24.7k 至 263.5k，Subzero 1.4k 至 96.7k。 |
| **3. 本机真实 CLI 与交互式 TUI 实测** | 真实 `dsh` `0.2.2-rc.5`、`pi` `1.7.0`、`kimi` `2.8.1`、`codex` `0.173.0`，对接本地 Mock 模型端点（`scripts/verify-dsh-e2e.mjs`、`scripts/verify-tui-e2e.mjs` 及各包 CLI 测试套件） | 端到端委派、子代理仅暴露 `bash`、Pi 原生 TUI 卡片（折叠与 `Ctrl+O` 展开）、Kimi `Agent` 无感路由至 `@subzero/core`、Codex Seatbelt 沙箱隔离与多窗口工作区隔离全部通过。 | 验证了宿主接线、TUI 渲染、沙箱强制、超时/中止清理与上下文回滚。使用脚本化 Mock 响应，未消耗生产环境付费 API。 |
| **4. 多轮对抗性红队与云端 CI** | 多轮可执行 `interrogate` 对抗审查 + **256 项 Vitest 测试** + GitHub Actions（`ubuntu-latest`） | 证实并修复了 HTTP 400 回滚丢输出、重复/截断工具调用、`EPERM` 进程组崩溃、后台 stdio 悬挂、密钥泄漏、ANSI/OSC 注入、安装器竞态及 Codex 多窗口串扰等缺陷。当前主干 0 个未决已证实缺陷。 | CI 在未安装 `codex` 二进制时会跳过真实 Codex 沙箱用例；Pi 与 Kimi 的交互式 TUI 由本地 PTY 脚本验证。 |

### Kimi K3.1 Pro 实测明细（原生 `spawn` vs Subzero）

在 DeepSeek Harness `0.2.2-rc.5` 中使用 `kth/kimi-k3.1-pro`（`reasoningEffort: high`）完成 36 次真实子代理运行。每次运行接收完全相同的 `prompt.md` 和全新的项目副本。完整原始数据与实验方法见 [`bench/README.md`](../../bench/README.md) 和 [`bench/results/kimi-k3.1-pro-summary.md`](../../bench/results/kimi-k3.1-pro-summary.md)。

| 指标（每组 18 次运行） | 原生 `spawn` | Subzero | 变化 |
| :--- | ---: | ---: | ---: |
| **判分通过率** | 15/18 (83.3%) | **17/18 (94.4%)** | 多通过 2 次 |
| **平均总输入 Token**（含缓存） | 122,563 | **21,144** | **-83%**（中位数 -85%） |
| **平均输出 Token** | 3,677 | **2,333** | **-37%** |
| **平均单任务成本**（按刊例价） | $0.0956 | **$0.0400** | **-58%** |
| **平均子代理耗时** | 175.7s | **86.6s** | **-51%**（中位数 83.4s vs 62.8s） |
| **平均模型调用次数** | 9.3 | **3.6** | **-61%** |

| 任务 | 原生通过率 | Subzero 通过率 | 原生平均输入 Token | Subzero 平均输入 Token | 原生平均成本 | Subzero 平均成本 |
| :--- | :---: | :---: | ---: | ---: | ---: | ---: |
| `expr-parser` | 3/3 | 3/3 | 98,717 | **19,958** | $0.0705 | **$0.0370** |
| `csv-normalizer` | 3/3 | 3/3 | 104,732 | **12,116** | $0.0845 | **$0.0365** |
| `async-worker` | 3/3 | 3/3 | 240,464 | **44,150** | $0.1861 | **$0.0852** |
| `ledger-report` | 0/3 | **2/3** | 82,845 | **17,486** | $0.0712 | **$0.0348** |
| `log-triage` | 3/3 | 3/3 | 179,142 | **30,690** | $0.1369 | **$0.0418** |
| `slow-report` | 3/3 | 3/3 | 29,476 | **2,461** | $0.0245 | **$0.0048** |

**限制因素与数字解释：** 在 `reasoningEffort: high` 档位下，Kimi K3.1 Pro 每一轮都有明显的推理停顿。原生 `spawn` 平均每任务调用模型 9.3 次（细粒度 `read`/`edit`/`bash` 交替），每轮都要重发完整的系统提示词、工具 Schema 和累计文件内容；Subzero 平均仅 3.6 次，通过合并 shell 操作与修剪过期输出降低了开销。输入 Token 降了 83% 而账单降了 58%，是因为缓存输入按 $0.20/1M 计费（未缓存为 $2.00/1M），而输出 Token（$10.00/1M）降幅为 37%。`ledger-report` 的 4 次失败均因子代理在最终摘要中提到了升级差价折算规则，但 `REPORT.md` 正文遗漏了判分脚本要求的具体表述；正式运行后未修改任何冻结的判分规则。

> **诚实结论：** 在 DeepSeek Harness 的 Kimi K3.1 Pro 上，Subzero 子代理在这 6 个任务上通过率更高，同时节省了 83% 的输入 Token 和 58% 的成本。但这仍是一项单模型、单宿主、6 个任务的实验。大型单仓、多小时长程任务以及跨宿主的并行扇出收益，仍欢迎社区一起复测与补充。

---

## 🛡️ 宿主支持矩阵

所有适配器共享 `@subzero/core`，不依赖任何 Python 运行时。

| 宿主 | 包 | 模型侧工具名 | 界面体验 | 执行安全边界 | 实测版本 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **DeepSeek Harness** | [`@subzero/dsh`](../../packages/dsh) | `subagent_freehand`（可切换默认 `subagent`） | 原生工具结果与最终 `[harness]` 计量行；专属图标与详情页 | `ctx.shell` 继承父会话 `sandboxPolicy`；低阶模型自动回退 `spawn` | `0.2.2-rc.5` |
| **Pi** | [`@subzero/pi`](../../packages/pi) | `subagent`（支持单任务与最多 8 任务 / 4 并发） | 原生 `pi-tui` 卡片：状态图标、实时动作、`Total:` 成本汇总、`Ctrl+O` 展开详情 | Pi 模型运行时 + 进程组托管的 Shell | `1.7.0` |
| **Kimi Code** | [`@subzero/kimi`](../../packages/kimi) | `mcp__subzero__delegate`（`Agent` / `AgentSwarm` 经 `PreToolUse` 自动路由） | 原生 MCP 工具行（`subzero: delegate`）+ `freehand` 技能 | 内置 stdio MCP 服务，自动脱敏密钥环境变量 | `2.8.1` |
| **OpenAI Codex** | [`@subzero/codex`](../../packages/codex) | `mcp__subzero__delegate`（`SessionStart` 自动识别 `workdir`） | 原生 MCP 工具调用 + `subzero:freehand` 技能 | `codex sandbox --permission-profile :workspace`（Seatbelt / Landlock） | `0.173.0` |
| **任意 MCP 客户端** | [`@subzero/mcp`](../../packages/mcp) | `delegate` | 纯文本交接摘要 + 状态行 + `[harness]` 计量 | 进程组托管 Shell + 环境变量脱敏 | MCP SDK `1.32.2` |

---

## ⚙️ 配置与安全默认值

- **按模型能力路由**：默认策略为 `{ mode: "auto" }`。前沿模型运行 Subzero 循环，低阶模型返回 `bypassed_policy`（在 DSH 中自动回退到内置 `spawn` Provider）。可通过 `{ mode: "always" }`、`{ mode: "never" }` 或 `allowedModels` / `deniedModels` 列表覆盖。
- **会话目录严格隔离**：每个子代理的 `transcript.json`、回滚快照和超长工具输出都写入宿主状态目录或系统临时目录下的独立子目录，绝不写入你的代码仓库，也不会污染 `git status`。
- **Shell 环境变量脱敏**：独立 MCP、Kimi 和 Codex 默认剔除 API Key、Token、密码、自定义 `env_key` 凭据及 `DATABASE_URL` 等敏感变量。仅在任务明确需要凭据时设置 `SUBZERO_BASH_INHERIT_SECRETS=1`。
- **Codex 工作区防护**：Codex `delegate` 按 Codex 父进程 PID 匹配当前窗口的 `SessionStart` 记录，拒绝写入该工作区根目录之外的路径（除非显式配置 `SUBZERO_CODEX_ALLOWED_ROOTS` 或 `SUBZERO_CODEX_ALLOW_OUTSIDE_WORKDIR=1`）。
- **模型单价配置**：独立 MCP 和 Codex 可通过 `SUBZERO_PRICE_INPUT`、`SUBZERO_PRICE_CACHED_INPUT`、`SUBZERO_PRICE_CACHE_WRITE`、`SUBZERO_PRICE_OUTPUT`（每百万 Token 美元单价）启用成本显示与 `max_cost_usd` 熔断；DSH 与 Pi 直接读取宿主返回的用量数据。

---

## ❓ 常见问题 (FAQ)

<details>
<summary><strong>为什么不把主代理也改成 FreeHand 模式？</strong></summary>

主代理的职责是与人协作。澄清模糊需求、审阅计划、在危险操作前请求确认，在主循环里都是必要能力。而子代理接收的是边界清晰的任务说明并无人值守运行，人类交互脚手架在子代理里只是摩擦。Subzero 把这两种角色清晰分开。
</details>

<details>
<summary><strong>Subzero 与 microsoft/FreeHand 或 dsh-freehand 有什么区别？</strong></summary>

[`microsoft/FreeHand`](https://github.com/microsoft/FreeHand) 是独立的 Python Harness，没有沙箱也没有子代理系统。[`dsh-freehand`](https://github.com/overboming/dsh-freehand) 替换的是 DeepSeek Harness 整个主会话的预设，且同一工作区共享一个 `.freehand/context.json`。Subzero 是专为**跨宿主并行子代理委派**自研的 TypeScript 引擎，具备按子代理隔离的上下文文件和宿主原生沙箱集成。
</details>

<details>
<summary><strong>小模型或旧模型能用 Subzero 吗？</strong></summary>

通常建议保持关闭。FreeHand 论文验证了能力反转现象：在 GPT-6 Sol、Claude Sonnet 5.5 和 DeepSeek V4.1 Flash 上，结构化的第一方 Harness 比极简循环高出 5.1 到 6.7 pp。Subzero 的 `auto` 策略内置了这一结论，默认不让低阶模型进入极简循环。
</details>

<details>
<summary><strong>Subzero 会把我的代码或上下文上传到第三方吗？</strong></summary>

不会。Subzero 完全在本地运行，只与你在宿主（或 `SUBZERO_API_BASE`）中配置的模型服务通信。上下文与工具输出保存在本地独立会话目录中，不包含任何遥测上报。
</details>

<details>
<summary><strong>如果子代理把自己的上下文文件改坏了怎么办？</strong></summary>

非法 JSON 或未配对的工具调用会在本地被拒绝，并告知模型原因，沿用原上下文。如果模型 API 因编辑返回 HTTP 400，Subzero 会恢复编辑前的完整快照（包括当轮已执行的工具输出），并将错误原因反馈给模型继续重试。
</details>

---

## 📚 文档与社区

- [架构设计与行动计划](../../research/04-architecture-and-action-plan.md)
- [FreeHand 论文与源码深度拆解](../../research/01-freehand-deep-dive.md)
- [DeepSeek Harness 适配指南](../../packages/dsh/README.md)
- [Pi 适配指南](../../packages/pi/README.md)
- [Kimi Code 适配指南](../../packages/kimi/README.md)
- [OpenAI Codex 适配指南](../../packages/codex/README.md)
- [自动化验证技能与特性映射](../../.agents/skills/verify-subzero/SKILL.md)
- [更新日志 (CHANGELOG)](../../CHANGELOG.md)
- 💬 **[LINUX DO (`linux.do`)](https://linux.do/)**

## 🤝 参与贡献

请先阅读 [CONTRIBUTING.md](../../CONTRIBUTING.md)。我们尤其欢迎以下方向的贡献：真实计费的「Subzero vs 原生子代理」基准测试套件、新的宿主适配器，或针对 `scripts/verify-dsh-e2e.mjs` / `scripts/verify-tui-e2e.mjs` 的可复现缺陷报告。

提交 Pull Request 前请运行完整检查：

```bash
pnpm run check
node scripts/verify-dsh-e2e.mjs
node scripts/verify-tui-e2e.mjs
```

## 🧩 作者的更多开源项目

- 🛡️ **[BLA (Blind LLM Agents)](https://github.com/qybaihe/bla)** · 开源蓝队防御 CLI 与 MCP 服务，保护客户端构建产物免受 AI 逆向代理还原。
- 🤖 **[BotArk](https://github.com/qybaihe/botark)** · 将主流 AI Bot 收进同一个 macOS / Windows / iOS / Android 原生工作台，支持多 Agent 协作室与受控本地 MCP。
- 🧠 **[mu (μ)](https://github.com/qybaihe/mu)** · 带轻量裁决内核的 Coding Agent Harness（Terminal-Bench 2.1 通过率 `+9.5 pp`）。

## 📄 开源协议

Subzero 的设计改编自微软研究院的 *Freehand: The Bitter Lesson Comes to Agent Harnesses*（[arXiv:2612.02442](https://arxiv.org/abs/2612.02442)，[`microsoft/FreeHand`](https://github.com/microsoft/FreeHand)，MIT 协议）。Subzero 是独立的 TypeScript 实现。

采用 [MIT 许可证](../../LICENSE)。

## Star 增长

<a href="https://www.star-history.com/?repos=qybaihe%2Fsubzero&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
   <img alt="qybaihe/subzero 的 GitHub Star 增长曲线" src="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
 </picture>
</a>
