# 跨 Harness 的 FreeHand 式 Subagent 插件：架构设计与行动计划

> 版本：v0.1（调研与方案设计稿）
> 日期：2026-12-03
> 前置阅读：
> - [01-freehand-deep-dive.md](./01-freehand-deep-dive.md)
> - [02-deepseek-harness-integration.md](./02-deepseek-harness-integration.md)
> - [03-pi-and-kimi-code-integration.md](./03-pi-and-kimi-code-integration.md)

---

## 1. 产品定位：为什么这个插件值得做？

### 1.1 一句话定位

> **主代理保留完整的“人味”（交互、审批、丰富工具），子代理切换为 FreeHand 模式（极简 Prompt、单一 Shell、自定超时、自管上下文、逐轮计量）——让明确任务在无人值守时跑得更快、更准、更省钱。**

### 1.2 市场与生态空档（已核实）

| 现有方案 | 覆盖范围 | 缺口 |
|---|---|---|
| `microsoft/FreeHand`（官方） | 独立单代理 Harness（Python） | 无 Subagent；无沙箱/审批，不适合直接当有人交互的主代理 |
| `overboming/dsh-freehand`（MIT） | DSH **主会话** Agent Preset | 接管整个会话（失去主代理交互）；工作区单一 `.freehand/context.json`，并行子代理会冲突；不支持 Pi / Kimi |
| `nicobailon/pi-subagents` 等 | Pi Subagent 编排 | 沿用 Pi 默认工具与阈值压缩，非 FreeHand 极简循环 |
| `aattaran/subagents-mcp` 等 | 跨 CLI 互相调用 | 只是把 CLI 包成 MCP，没有改变子代理内部的循环与上下文管理 |
| **本插件（暂名 `subzero`）** | **DSH / Pi / Kimi Code 的 Subagent 层** | **目前为空档；且是 FreeHand 论文结论亲自点名的下一步方向** |

---

## 2. 核心设计原则（从论文与源码中提炼）

1. **只下放决策，不下放边界（Boundaries in Environment, Not in Prompt）**
   - Prompt 里不写任何工作流、编码规范、安全说教（避免论文 5.4 节的“虚假拒绝”和“过度依赖用户”）。
   - 安全、权限、预算上限由宿主执行环境强制保证（DSH 走 `ctx.shell.execute` 继承 `ctx.sandbox`；其他宿主用 `pre_bash` 钩子 + 环境变量脱敏 + worktree 隔离）。
2. **四大支柱缺一不可，但分优先级**
   - **P0（MVP 必需）**：~200 词描述性 Prompt + 单一 `bash(command, timeout_s)` + 逐轮 Meter。
     - 论文消融证明：**分数提升主要来自这里**（去掉 Codex Prompt+Tools 后，仅换回 Prompt+工具就掉 2.5–3.8 pp，成本涨 53%–68%）。
   - **P1（长任务降本关键）**：模型自编辑上下文（`transcript.json`）+ 关闭阈值自动压缩。
     - 短任务几乎不触发（0.2%），长任务（60+ 轮）能降低 19%–64% 输入 Token。
3. **按模型能力路由（Crutch-to-Cage 开关）**
   - 弱模型（如 DeepSeek V4.1 Flash、Sonnet 5.5、GPT-6 Sol）在 FreeHand 下分数下降 5–7 pp。
   - 插件必须提供 `modelPolicy`：只对前沿/高推理档位模型启用 FreeHand 循环，弱模型自动回退宿主原生 Subagent。
4. **并行安全与隔离**
   - 每个子代理拥有独立的 `transcript.json`（按 `childId` 隔离），绝不共享工作区级上下文文件。
   - 可选 `worktree` 隔离模式，避免多个写代码的子代理互相踩踏。

---

## 3. 技术路线选型：共享 TS 核心 vs 包装 Python 运行时

### 3.1 两种路线对比

| 维度 | 路线 A：共享 TypeScript 核心 + 原生适配器（推荐） | 路线 B：包装 `microsoft/FreeHand` Python 运行时 |
|---|---|---|
| **核心实现** | 用 TS 实现 FreeHand 循环状态机（约 400–600 行：Prompt、bash schema、transcript 校验/回滚、Meter） | 子进程调用 `freehand -p - --json` 或直接跑 `runtime/agent.py` |
| **模型鉴权** | **直接复用宿主的 LLM 通道**（DSH `ctx.llm`、Pi `createAgentSession`、Kimi `-p`），无需导出用户的 OAuth/API Key | 需把宿主的模型路由/API Key 映射为 `api_base` + `api_key_env`；ChatGPT/Claude 订阅 OAuth 难处理 |
| **安全沙箱** | DSH 可直接走 `ctx.shell.execute()`，**原生继承 Seatbelt / bwrap 沙箱** | Python 子进程在宿主沙箱外执行，需额外套沙箱或 `pre_bash` |
| **UI / 可观测性** | 易映射为宿主原生的工具卡片、进度事件和 Meter 投影 | 需解析 JSONL 再二次桥接 |
| **分发依赖** | 纯 npm 包（Node >= 22，三个宿主全是 Node 22+） | 依赖用户机器有 `python3`（3.9+）或已安装 `freehand` |
| **多模态看图** | 需适配各宿主图片块格式 | 原生支持 base64 插入 `transcript.json` 看图 |

### 3.2 推荐架构：`subzero-core` + 三个宿主适配器（Monorepo）

三个目标宿主（DSH、Pi、Kimi Code）**全部是 Node.js 22+ / TypeScript 生态**，因此推荐 **pnpm monorepo**：

```text
subzero/
├── packages/
│   ├── core/                 # @subzero/core：与宿主无关的 FreeHand 循环引擎
│   │   ├── prompt.ts         # 200 词描述性 Prompt（基于微软 MIT prompt.md 适配子代理）
│   │   ├── loop.ts           # ReAct 循环：无工具调用即结束；空回复重试；max_turns / max_cost 熔断
│   │   ├── transcript.ts     # 可编辑上下文：SHA 检测、尾部保留、tool_call/result 配对校验、last_good 回滚
│   │   ├── meter.ts          # 逐轮 [harness] 状态行（turn / context / in(cached) / out / $ / elapsed）
│   │   └── policy.ts         # 模型能力路由（Crutch-to-Cage 开关）与预算策略
│   ├── dsh/                  # DSH Bundle（Cordis 插件 + Preset/Provider + Web 工具卡片）
│   ├── pi/                   # Pi Extension / Package（pi.registerTool + SDK createAgentSession）
│   ├── kimi/                 # Kimi 插件（kimi.plugin.json + agents/*.md + PreToolUse Hook）
│   └── mcp/                  # @subzero/mcp：通用 stdio MCP Server（供 Kimi 及任何 MCP 宿主使用）
└── evals/                    # 对比评测脚本（原生 Subagent vs Subzero Subagent）
```

**`@subzero/core` 的宿主抽象接口（Ports & Adapters）**：

```ts
export interface SubzeroHostPorts {
  // 发起一次模型流式调用（由宿主注入自己的鉴权与模型路由）
  streamModel(req: {
    systemPrompt: string
    messages: unknown[]        // 当前生效的上下文（可能被模型编辑过）
    tools: [typeof BASH_TOOL_SCHEMA]
    signal: AbortSignal
  }): Promise<ModelTurnResult> // 归一化的 assistant 输出、bash 调用列表、usage（含缓存与成本）

  // 执行 bash 命令（由宿主注入沙箱与超时控制）
  execBash(args: {
    command: string
    timeoutS: number
    signal: AbortSignal
  }): Promise<{ stdoutStderr: string; exitCode: number }>

  // 上下文持久化与变更检测（文件或宿主 Session 投影）
  transcript: TranscriptStore

  // 可选：进度事件上报给宿主 UI
  onEvent?(event: SubzeroEvent): void
}
```

---

## 4. 三大宿主的具体落地方案

### 4.1 DeepSeek Harness（首发平台，体验可做到最好）

- **插件形态**：DSH Bundle（`package.json` + `cordis.patch.yml` + Host 插件 + Client 工具卡片）。
- **Subagent 接入**：实现 `SubagentProvider`（`name: 'subzero'`），通过 `ctx.subagents.registerProvider()` 注册，并用 `dsh-tool-subagent` 配置 `provider: 'subzero'`（或提供开关接管默认 `subagent` 工具）。
- **循环选择**：
  - 推荐 **方案 B（`start()` + 进程内运行 `@subzero/core`）**：
    - `streamModel` 对接 `ctx.llm.prepareCall()` / `ctx.llm.stream()`（继承父/子会话模型路由）；
    - `execBash` 对接 `ctx.shell.execute()`，**直接继承 DSH 的沙箱策略**，且子代理 `approval/policy` 为 `'never'`，不会弹窗打扰用户；
    - 每个子代理的 `transcript.json` 存放在会话私有目录（如 `$DSH_HOME/.../subzero/<childId>/transcript.json`），彻底避免 `dsh-freehand` 的同工作区文件冲突。
  - 若需要 DSH 原生「子会话标签页 + `send_message` 续聊」，可叠加 **方案 A（Preset + `surfaceOp` 持久化表面替换）** 作为可选模式（可参考 MIT 的 `dsh-freehand` 实现，但把上下文文件改为按 `sessionId` 隔离）。
- **UI 增强**：通过 `dsh-client-ui-tool` 为 `subagent` 工具行注册自定义展开卡片，实时展示子代理的 `[harness]` Meter、上下文修剪次数（`context_edit`）和最终产出，解决外部子代理在 DSH 中原生不可点击、无状态显示的短板。

### 4.2 Pi（原生扩展，实现最轻快）

- **插件形态**：Pi Package（`pi install npm:pi-subzero` 或 `pi install git:...`）。
- **Subagent 接入**：`pi.registerTool({ name: "subagent" / "freehand_delegate" })`，支持单任务与并行 `tasks`。
- **子代理运行**：优先用 Pi SDK `createAgentSession({ tools: ['bash'], customTools: [...], sessionManager: SessionManager.inMemory() })` 在进程内跑 `@subzero/core`（也可用 `pi --mode json -p --no-session --tools bash` 子进程隔离）。
- **关键钩子**：
  - `before_agent_start`：注入 FreeHand 200 词 Prompt；
  - `session_before_compact`：返回 `{ cancel: true }` 关闭 `window - 16,384` 自动压缩；
  - `turn_end`：提交 `context_edit` 条目实现上下文修剪，并用 `event.message.usage.cost.total` 生成精确的美元 Meter 行。

### 4.3 Kimi Code（MCP + 插件组合，绕开引擎限制）

- **现状约束**：Kimi 插件清单不支持进程内自定义工具；`PreCompact` 钩子不可取消 85% 自动压缩；MCP 默认超时仅 60 秒。
- **推荐方案**：**`@subzero/mcp` + Kimi 插件（`kimi.plugin.json`）**：
  1. **MCP Server**：暴露 `delegate` 工具，后端运行 `@subzero/core`（或派生 `kimi -p --agent-file ... --output-format stream-json` 无头子进程），在独立进程里实现真正的上下文自编辑与无阈值压缩。配置 `"deferred": false`，并将 `[mcp] tool_timeout_ms` 调至 30 分钟以上（或采用后台任务 + 查询模式）。
  2. **自定义 Agent 覆盖**：插件内置 `agents/freehand.md`（`tools: [Bash]`，含 FreeHand Prompt + 明确的 handoff 交付要求），并可选择 `override: true` 替换 `coder`。
  3. **PreToolUse 钩子**：拦截内置 `Agent` / `AgentSwarm` 调用，通过 `hookSpecificOutput.updatedInput` 将符合条件的任务路由到 `freehand` profile 或提示主代理使用 `mcp__subzero__delegate`。

---

## 5. 关键细节与避坑清单

1. **超时单位统一**：`@subzero/core` 对外统一用 **秒（`timeout_s`，1–86400，默认 120s）**，在 Kimi 适配器层转换为毫秒，并关闭“前台 60 秒自动转后台”的行为（避免论文中 334 次轮询的灾难）。
2. **上下文编辑安全回滚**：
   - 模型用 bash 改坏 JSON → 忽略并提示；
   - 破坏了 `tool_use` / `tool_result` 配对 → 本地校验直接拒绝并说明原因；
   - 被 LLM API 以 400 拒绝 → 自动回滚到 `last_good` 快照，把 API 错误反馈给模型自我修复。
3. **Meter 成本控制**：成本单价表内置主流模型价格，同时允许用户配置 `prices`；对无法获知单价的模型只显示 Token 与耗时。
4. **Handoff 交付契约**：子代理结束时（不调用工具直接回复），返回给父代理的内容应包含：**完成摘要、变更文件路径、验证结果、遗留风险 + 最终 Meter 汇总**。
5. **默认安全基线**：
   - 默认只读取用户级插件配置，不自动加载项目级 `.pi/` / `.kimi-code/` 下的覆盖配置；
   - 默认剔除 `*KEY*` / `*SECRET*` / `*TOKEN*` 环境变量（除非任务显式需要）；
   - 提供 `pre_bash` 拒绝规则（如禁止 `git push --force`），不写进 Prompt。

---

## 6. 分阶段行动计划（Roadmap）

### Phase 0：技术验证（Spike，预计 1–2 天）
- [ ] 在 DSH 中验证：Host 插件内调用 `ctx.llm.stream` + `ctx.shell.execute` 跑通最小循环，确认沙箱继承与 Token 计量。
- [ ] 验证 `SubagentProvider.start()` 注册后，父代理通过 `subagent` 工具调用并能收到完成通知。
- [ ] 跑通一个真实任务的 FreeHand 式子代理 Demo（例如“扫描仓库并修复失败的测试”）。

### Phase 1：核心引擎 + DSH 插件 MVP（预计 3–5 天）
- [ ] 实现 `@subzero/core`（Prompt、单 Bash、Meter、模型路由开关）。
- [ ] 实现 DSH Bundle：Subagent Provider、沙箱继承、按子代理隔离的上下文文件。
- [ ] 实现 DSH Web 端 Subagent Meter / 过程展开卡片。
- [ ] 在本机 DSH 实际安装，用真实编码任务验证（含中断、超时、长任务上下文修剪）。

### Phase 2：上下文自编辑（P1 能力，预计 2–3 天）
- [ ] 实现 `transcript.json` 自编辑 + `last_good` 回滚 + 工具配对校验。
- [ ] 关闭子代理的阈值自动压缩，验证长任务下的 Token 降幅。

### Phase 3：Pi 与 Kimi Code 适配（预计 4–6 天）
- [ ] 发布 `pi-subzero` 扩展（复用 `@subzero/core` + Pi SDK + `context_edit`）。
- [ ] 发布 `@subzero/mcp` 与 `kimi.plugin.json`（含 Agent 覆盖与超时配置）。

### Phase 4：评测与开源发布（预计 2–3 天）
- [ ] 建立 `evals/`：选 15–20 个真实仓库任务（Bug 修复、单测补齐、日志/性能分析、长构建），对比「原生 Subagent vs Subzero Subagent」的成功率、总 Token、成本、耗时与人工干预次数。
- [ ] 补齐中英文 README、架构图、演示 GIF，发布 npm 与 GitHub Release。

---

## 7. 需要你拍板的三个决策点

1. **首发平台**：建议 **先做 DeepSeek Harness**（当前环境可直接开发+真机验证，且 DSH 默认 34 个工具/6.5K 前缀，论文中成本比 FreeHand 高 4 倍，Subagent 改造收益最大；同时避开 `dsh-freehand` 的主会话赛道）。是否同意？
2. **引擎路线**：建议 **TypeScript 原生核心（`@subzero/core`）**，以便直接复用宿主的模型登录态与 DSH 沙箱；Python 官方运行时作为后续可选引擎。是否同意？
3. **与 `dsh-freehand` 的关系**：建议 **独立做 Subagent 层**，但上下文表面替换（`surfaceOp`）部分可参考其 MIT 代码并注明出处；后续也可考虑与其作者合作，让 `dsh-freehand` 作为本插件在 DSH 的底层 Preset 依赖。你倾向于独立实现还是寻求合作？
