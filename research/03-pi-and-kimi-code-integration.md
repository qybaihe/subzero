# Pi 与 Kimi Code Subagent 架构及插件切入点调研

> 调研日期：2026-12-03（基于官方仓库源码与文档核实）

---

## 1. 身份确认与版本现状

| 维度 | Pi | Kimi Code |
|---|---|---|
| **当前官方仓库** | [`earendil-works/pi`](https://github.com/earendil-works/pi)（旧名 `badlogic/pi-mono`，官网 [pi.dev](https://pi.dev)） | [`MoonshotAI/kimi-code`](https://github.com/MoonshotAI/kimi-code) |
| **语言 / 运行时** | TypeScript (ESM)，Node.js `>=22.19.0` | TypeScript monorepo，Node `>=22.19.0` |
| **npm 包** | `@earendil-works/pi-coding-agent`（v1.7.0；0.74.0 起从 `@mariozechner/*` 迁移） | `@moonshot-ai/kimi-code`（v2.8.1，CLI 为 `kimi`） |
| **已停更旧版** | — | Python 版 [`MoonshotAI/kimi-cli`](https://github.com/MoonshotAI/kimi-cli) 已归档（2026-09-22），YAML agent 规范已过时 |
| **产品形态** | CLI / TUI、SDK、RPC 模式 | CLI/TUI、VS Code 扩展、Electron 桌面端、`kimi web` (REST/WS)、`kimi acp` |
| **FreeHand 论文审计** | 4 个默认工具（read/write/edit/bash），~1.2K tokens 前缀，`tokens > window - 16,384` 触发自动压缩 | 未被 FreeHand 论文直接评测 |

---

## 2. Pi：Subagent 机制与扩展点

### 2.1 现状
- **核心刻意不内置 Subagent**（README：*"skips features like sub-agents and plan mode"*）。
- 官方示例 `packages/coding-agent/examples/extensions/subagent/` 通过 `pi.registerTool({ name: "subagent" })` 派生子进程：
  ```bash
  pi --mode json -p --no-session [--model <m>] [--tools read,bash,...] [--append-system-prompt <tmp.md>] "Task: <task>"
  ```
  父进程解析 JSONL `message_end` 事件，累加 token 和 `cost.total`。
- 社区扩展（如 `nicobailon/pi-subagents` 等）均沿用 Pi 标准工具集和自动压缩，**没有 FreeHand 式极简循环**。

### 2.2 原生扩展能力（`~/.pi/agent/extensions/` 或 Pi Package）
Pi 的进程内 TS 扩展 API 非常完备，**可行性极高**：
- **单 Bash 工具**：`pi.setActiveTools(['bash'])` 或 `--tools bash`；`pi.registerTool()` 同名覆盖内置 `bash`，将 `timeout` 参数改为 FreeHand 风格的 `timeout_s`。
- **200 词 Prompt**：`before_agent_start` 钩子返回 `{ systemPrompt }` 或 `forceSystemPrompt`。
- **关闭自动压缩**：`session_before_compact` 返回 `{ cancel: true }`。
- **模型自编辑上下文**：在 `turn_end` / `agent_before_settle` 返回 `context_edit` 条目（`{ type: "context_edit", targetId, replacement: null | "..." }`），从模型上下文中省略或替换历史节点，同时保留原始 JSONL 日志；或在 `context` 钩子中直接过滤 `event.messages`。
- **逐轮 Meter**：`turn_end` 的 `event.message.usage` 直接提供精确的 `input` / `output` / `cacheRead` / `cacheWrite` / `cost.total`，可通过 `tool_result` 或 `custom_message` 注入 `[harness] turn ...` 状态行。
- **无审批摩擦**：Pi 本身无权限审批系统。

---

## 3. Kimi Code：Subagent 机制与扩展点

### 3.1 现状
- 核心引擎在 `packages/agent-core-v2`，主代理通过 **`Agent`** 和 **`AgentSwarm`** 工具委派任务。
- 内置三种 profile：`coder`（19 个工具）、`explore`（只读）、`plan`（无 shell）。
- 子代理是**同进程内的隔离作用域**，只返回最终文本；状态存于 `<session_dir>/agents/<agent_id>/wire.jsonl`。
- **限制**：
  - 内置 `Agent` 工具描述明确限制 *"Do not launch a subagent unless the user explicitly asks for one..."*。
  - 自动压缩阈值为 85% 或剩余 <50K tokens，**`PreCompact`/`PostCompact` 钩子仅可观察，无法取消或替换压缩**。
  - Bash 超时单位为毫秒，前台默认 60s（超时转后台），MCP 工具默认超时仅 60s（`[mcp] tool_timeout_ms`）。

### 3.2 扩展能力
1. **插件 + 自定义 Agent 覆盖 + Hooks + MCP（推荐原生路线）**：
   - `kimi.plugin.json` 支持 `agents`、`hooks`、`mcpServers`、`systemPrompt`、`commands`、`skills`（**不支持 `tools` 字段**）。
   - 在插件 `agents/coder.md` 设 `override: true`、`tools: [Bash]`，写入 FreeHand 200 词提示，直接替换内置 `coder`（需手动补上 handoff 提示，因为自定义 agent 不会自动附加）。
   - 用 `PreToolUse`（匹配 `Agent`/`AgentSwarm`）的 `hookSpecificOutput.updatedInput` 改写委派目标，或用 `PostToolUse` 的 `updatedToolOutput` 追加 Meter（需自行解析 `wire.jsonl`，因为钩子不直接传 token 用量）。
2. **MCP Server 暴露 `freehand_delegate` + 独立子进程后端（跨框架共享核心首选）**：
   - 在 `~/.kimi-code/mcp.json` 或插件 `mcpServers` 中声明。
   - 后端运行 FreeHand Python 循环，或派生 `kimi -p --agent-file ./freehand.md --output-format stream-json "<task>"`（`-p` 默认 `auto` 权限，无人工审批）。
   - 需调大 `[mcp] tool_timeout_ms` 并设 `"deferred": false`。
3. **Node SDK 限制**：`@moonshot-ai/kimi-code-sdk` 和 `agent-core-v2` 均为 `private: true` 未发布，且 SDK 硬编码禁用了自定义工具回调，不适合直接依赖。

---

## 4. 现有相关开源项目（差异化参考）

1. **`overboming/dsh-freehand`**：DSH 的 FreeHand Agent Preset（~225 词提示、单 bash/pwsh、上下文自编辑文件、逐轮 meter）。属于**单代理替换**，不是跨 Harness 的 Subagent 插件。
2. **`aattaran/subagents-mcp`**：把 `kimi`、`codex`、`claude`、`gemini` CLI 包装成 MCP 工具供其他宿主调用，支持多轮恢复，但不是 FreeHand 极简循环。
3. **Pi 社区 Subagents**（`nicobailon/pi-subagents` 等）：传统多代理编排，非 FreeHand 式。

---

## 5. 跨框架落地的共性风险

1. **超时单位与默认值差异**：FreeHand/Pi 用秒，Kimi Code 用毫秒；MCP 默认 60s 超时对长任务子代理是硬杀伤，必须调大或改后台任务模式。
2. **Prompt Cache 失效代价**：无论是 Pi 的 `context_edit` 还是 DSH 的 `surfaceOp`，编辑历史前缀都会导致该轮缓存部分重建。短任务（<20 轮）不应强迫模型编辑上下文。
3. **项目级配置注入风险**：`.pi/agents/*.md`、`.kimi-code/agents/*.md`（`override: true`）、`.kimi-code/mcp.json` 都可被恶意仓库劫持。插件默认应只启用用户级配置。
4. **安全边界**：Pi 无权限系统，Kimi `-p` 默认 `auto` 模式，FreeHand 无沙箱。必须依赖宿主沙箱（如 DSH `ctx.sandbox`）或外部容器/受限 worktree + 环境变量脱敏。
