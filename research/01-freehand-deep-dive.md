# FreeHand 深度调研（源码 + 论文一手分析）

> 调研日期：2026-12-03
> 项目：[microsoft/FreeHand](https://github.com/microsoft/FreeHand)（MIT 协议，Alpha 阶段，`freehand-ai` v0.1.1）
> 论文：[Freehand: The Bitter Lesson Comes to Agent Harnesses](https://arxiv.org/abs/2612.02442)（arXiv:2612.02442，2026-12-01 提交，MSRA AgentOpt 系列，HuggingFace 日榜 #1）

---

## 1. 核心结论（TL;DR）

1. **FreeHand 不是多代理框架，自身没有任何 Subagent 实现**（`src/freehand/` 全文检索无 subagent/delegate/spawn 逻辑）。它是一个**单代理极简运行时**。
2. **用户的判断与论文结论高度吻合**：FreeHand 去掉的正是「面向人类交互/弱模型保护」的预设（如请求用户许可、固定流程、固定超时、阈值压缩）。论文 5.4 节证实：重 Prompt 会导致模型在遇到障碍时**过度依赖用户而停摆**（Turn-1  halt 让用户提供 PDF，3/3 失败）；而 FreeHand 会自主寻找替代数据源完成目标（3/3 通过，均分 0.96）。
3. **「把 FreeHand 用在 Subagent 场景」正是论文作者点名的未来方向**：论文第 7 节结论明确指出：*"Third, the same principle extends naturally beyond a single agent, to letting models decide how to divide work among sub-agents and how to spend explicit budgets of time and cost."*
4. **工程上极易嵌入**：FreeHand 的 `src/freehand/runtime/` 是**纯 Python 标准库实现（兼容 Python 3.9+）**，无需 pip 安装依赖即可通过 `python3 src/agent.py` 独立运行；官方 `freehand -p "..." --json` 也提供逐行 JSON 事件流。

---

## 2. FreeHand 的三大核心机制（A1 / A2 / A3）

论文将传统 Harness 替模型做的决定归纳为三类，FreeHand 全部交还给模型：

| 维度 | 传统 Harness（Codex / Claude Code / DSH / Pi） | FreeHand |
|---|---|---|
| **A1: 策略（Strategy）** | 数千词行为规范、工作流、运行时 `<system-reminder>` | **~200 词纯描述性 Prompt**（0.35K tokens），零规则、零提醒 |
| **A2: 执行（Execution）** | 10–34 个预置工具、固定超时（30s/120s）、提前返回的 PTY | **单一 `bash(command, timeout_s?)` 工具**，模型自设 1–86400 秒超时 |
| **A3: 记忆（Memory）** | 只增不减的历史 + 固定阈值自动摘要压缩 | **可编辑的 `transcript.json`**，模型用 bash 自行删减/重组上下文 |
| **反馈（Meter）** | 藏在 UI 里或触发压缩时才感知 | **每轮追加一行状态栏**：轮次、上下文 tokens、累计输入/缓存/输出、成本、耗时 |

### 2.1 逐字 System Prompt（`src/freehand/prompt.md`）

```text
You are a coding agent. You run inside a minimal framework: one loop that sends this conversation to you, executes the tools you call, and appends their results. Nothing else is decided for you. How you approach the task, how you use your context, and so on are all yours to manage. We do not restrict how you complete the task; your goal is to complete it as efficiently and accurately as possible, giving it your best effort.

Tool: bash.

Your editable context is stored in {transcript_path}. The framework writes it after every turn. You can edit it to remove, shorten or reorganize anything; if the file changes, your version is what gets sent next. Good context management should reduce overhead and remove irrelevant information from the context so you can stay more focused and do better work. To view an image, add it as {image_part} to {transcript_path}; you will see it on the next turn.

After each turn the framework appends one line with the turn number, the current context size, tokens and cost so far, and elapsed time. When the task is done, reply without calling a tool: that reply ends the task, so say what was produced and where.
```

### 2.2 单一 Bash 工具与状态栏（`src/freehand/runtime/agent.py`）

- **工具 Schema**（`agent.py:294-314`）：
  - `command: string`（必填）
  - `timeout_s?: integer`（1–86400 秒，默认 120 秒；`agent.py:1480-1487`）
  - `description: string`（必填，给人看的简短动作描述，不给模型看推理）
  - 长任务建议模型自己 `nohup CMD > LOG 2>&1 &` 后读日志，而非固定间隔轮询。
- **每轮状态栏**（`agent.py:1575-1581`）：
  ```text
  [harness] turn 12 | context 48,720 tokens | total in 312,400 (cached 280,100) out 8,204 | $1.24 | 4.2 min elapsed
  ```
  只报告事实，不告诉模型该怎么做。

### 2.3 上下文自编辑协议（`agent.py:988-1039`, `1662-1830`）

这是工程实现上最精巧的部分，直接决定我们能否在插件里复刻：

1. **落盘格式**：每轮结束将当前消息数组以 **Provider 原生 API 格式**写入 `$FREEHAND_SESSION/transcript.json`（`{"items": [...]}`），同时记录 SHA-256（`self.transcript_sha`）和已保存长度（`self.saved_len`）。
2. **变更检测**：每轮调用模型前、以及**同一轮内 bash 执行完毕后**（`agent.py:1820`），检查文件 SHA 是否变化。
3. **中途编辑保留尾部**：如果模型在本轮 bash 中编辑了 `transcript.json`，`self.items[self.saved_len:]`（即本轮刚产生的 assistant 输出和 tool result）会**追加在编辑后的 items 之后**（`agent.py:1009-1022`），不会丢失当前轮结果。
4. **双重容错回滚**：
   - **JSON 解析失败**：忽略本次修改，沿用旧上下文，并通过 note 告知模型（`agent.py:1015-1018`）。
   - **API 拒绝（HTTP 400）**：只有被 API 成功接受的 transcript 才会写入 `.state/transcript.last_good.json`（`agent.py:996-997`）。若编辑后的请求被 API 以 400 拒绝（如破坏了 tool_use/tool_result 配对），自动回滚到 `last_good.json`，把错误信息反馈给模型重试（`agent.py:1708-1716`）。
5. **原生多模态**：因为 transcript 是原生格式，模型可以用 bash 把截图 base64 编码为 `input_image` / `image` / `image_url` 块插入 `transcript.json`，下一轮即可“看图”，看完再删掉——**不需要专门的看图工具**。
6. **缓存权衡**：未编辑的前缀自动命中 Provider Prompt Cache；编辑会触发部分缓存重建，但换来后续所有轮次上下文体积的永久下降。

---

## 3. 关键实验数据与消融结论

### 3.1 主基准（5 大基准、3 个前沿模型家族、11 个设定）

- **对比对象**：Codex、Claude Code、Gemini CLI、OpenCode、**Pi**、**DeepSeek Harness**、mini-swe-agent。
- **结果**：FreeHand 在全部 11 个设定中**分数最高、成本最低、平均耗时最短**。
  - 相比各模型第一方 Harness：平均 **+5.1 pp**，成本 **-49%**。
  - 相比 **Pi**：平均 63.2% vs 59.3%，成本 $3.23 vs $4.49（**-28%**）。
  - 相比 **DeepSeek Harness**（0.2.2rc2）：10 个设定全面领先 +2.3 ~ +10.9 pp（平均 +5.8 pp），成本 $3.23 vs $12.76（**-75%**）。

### 3.2 受控消融实验（论文 5.2 节 / 附录 E，GPT-6-astra）

| 变体 | TB4 分数 / 成本 | ALE 分数 / 成本 | 结论 |
|---|---|---|---|
| **FreeHand 完整版** | **57.1%** / **$3.12** | **67.5%** / **$1.92** | 基线 |
| **去掉上下文自管理**（改为 90% 阈值自动压缩） | 56.8% / $3.35（+7% 成本，输入 +41%） | 67.7% / $2.28（+19% 成本，输入 +56%） | **准确率几乎不变**，但长任务成本显著上升 |
| **换回 Codex 的 Prompt + 22 个工具** | 54.6%（-2.5 pp）/ $4.78（+53% 成本） | 63.7%（-3.8 pp）/ $3.23（+68% 成本） | **分数下降的主因是 Prescriptive Prompt + 专用工具** |
| **mini-swe-agent**（仅 bash，但固定 30s 超时 + 6 步模板） | 53.7%（-3.5 pp）/ $4.21（+35% 成本） | — | 只简工具、不交还控制权（超时/流程）反而更糟 |

**对产品设计的核心启示**：
- **收益大头来自 A1（去掉行为规则）+ A2（单一 bash + 自定超时）**；
- **A3（上下文自编辑）在短任务上几乎不触发（AutomationBench 仅 0.2% 任务编辑），但在 60–110 轮的长任务和 GUI 任务上（58%–92% 触发率）能降低 19%–64% 的累计输入 Token**。
- 因此做 Subagent 插件时，**A1 + A2 + Meter 是 MVP 的核心**，A3（上下文自编辑）是长任务降本的关键差异化能力。

### 3.3 能力反转（Crutch-to-Cage，论文 5.2 节）

- 在弱模型上，传统 Harness 的保护仍然有效：
  - GPT-6 Sol：Codex 34.9% vs FreeHand 29.2%
  - Claude Sonnet 5.5：Claude Code 41.6% vs FreeHand 34.9%
  - **DeepSeek V4.1 Flash：DeepSeek Harness 28.9% vs FreeHand 23.8%**
- **启示**：插件必须支持**按模型/按任务开关**（Model-aware Routing），不能无脑全局替换所有 Subagent！弱模型或高风险任务应回退到传统 Subagent。

### 3.4 固定超时的灾难（论文 5.4 节）

- 在 `ctr-optimization` 任务上，mini-swe-agent 的 30 秒硬超时导致模型陷入 **334 次轮询**，单次运行花费 **$45.99**（FreeHand 自设超时一次等待完成，仅 **$3.92**，相差 12 倍）。
- Claude Code 的 120s 超时 + 预算提醒，在 `ambient-rna-correction` 上烧了 298 轮仍未通过；FreeHand 3/3 通过。

---

## 4. 工程嵌入方式（官方已有的两条路径）

### 路径 A：独立 Python 运行时（零依赖，容器/子进程模式）

`src/freehand/runtime/` 仅依赖 Python 标准库（仅 Anthropic 原生 SDK 在选用 Anthropic 时需要，OpenAI Chat Completions / Responses 纯 `urllib` 实现）。

官方 Harbor 适配器（`src/freehand/integrations/harbor.py`）的做法：
1. 准备会话目录 `$FREEHAND_SESSION`，放入：
   - `src/`（即 `runtime/` 目录拷贝）
   - `prompt.md`
   - `config.json`（模型、`api_base`、`api_key_env`、`workdir`、`max_turns`、`max_cost_usd`、`pricing_per_token`、`context_window`、`shell_environment_policy` 等）
   - `task.md`（任务描述）
2. 执行 `FREEHAND_SESSION=<dir> bash <dir>/src/run.sh`（即 `python3 src/agent.py`）。
3. 读取 `<dir>/log/result.md` 获取最终总结；轮询 `<dir>/.state/meta.json` 获取实时 `input_tokens` / `cached_tokens` / `output_tokens` / `cost_usd`。
4. **安全边界**：运行时的 `Agent` 暴露 `pre_bash_hook(command) -> str | None`（返回非空字符串即拦截并把原因反馈给模型，`src/freehand/hooks.py:78-91`），同时支持 `shell_environment_policy` 过滤 `*KEY*`/`*SECRET*`/`*TOKEN*` 环境变量。

### 路径 B：FreeHand CLI 无头 JSON 模式

```bash
freehand -p "TASK" --json
# 或用 -p - 从 stdin 读入任务
```

stdout 逐行输出 JSON 事件（schema v1，`docs/usage.md:287-302`）：
- `session`：会话 ID 与路径
- `model_call` / `text` / `reasoning`：轮次与流式文本
- `tool_start` / `tool_end`：bash 调用与结果
- `context_edit`：模型编辑上下文的前后条目数
- `result`：`status`、`summary`、`session`、`model`、`usage`

---

## 5. 对「跨 Harness FreeHand 式 Subagent 插件」的初步启示

1. **为什么 Subagent 是 FreeHand 理念的最佳落地场景？**
   - **主 Agent（Main Loop）**：需要跟人交互、确认权限、对齐意图、处理模糊需求 → 适合传统重 Harness。
   - **子 Agent（Subagent）**：接收明确、边界清晰的任务，无人值守执行，只向父 Agent 返回结果 → 任何“问用户”“等审批”“走固定流程”都是纯摩擦。FreeHand 的“零打扰、自主排障、自定超时、自管上下文”恰好命中痛点。
2. **必须保留的宿主能力（不能照抄 FreeHand 的无沙箱）**：
   - FreeHand 官方明确“无沙箱、无审批”。嵌入 DSH / Pi / Kimi Code 时，**安全边界必须下沉到宿主环境**（如 DSH 的 `ctx.sandbox` / Seatbelt / bwrap，或子代理独立 worktree + 环境变量脱敏 + `pre_bash` 策略钩子），而不是写进 Prompt。
3. **计量与可观测性**：
   - 父 Agent 需要知道子 Agent 花了多少 token / 多少钱 / 为什么返回，需要把 `result.usage` 与 `context_edit` 事件映射回宿主的子代理会话/任务面板。
