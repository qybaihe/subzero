# Subzero

为 DeepSeek Harness、Pi、Kimi Code 和 OpenAI Codex 提供 FreeHand 式极简子代理。

[English](./README.md)

Subzero 保留主代理的完整交互工具与审批流程。当主代理下发边界清晰的任务时，子代理切换到共享的极简 TypeScript 引擎（`@subzero/core`）运行。

## 为什么只改子代理

微软研究院的 [FreeHand 论文](https://arxiv.org/abs/2612.02442) 证明，预设的工作流、庞大的工具集、固定命令超时和阈值自动压缩会限制前沿模型在自主任务上的表现。论文还指出，冗长的行为规范会让模型在能够自主排障时仍然停下来向用户索要输入。

主代理需要与人交互，以澄清模糊需求并确认敏感操作。子代理接收明确的任务说明并无人值守运行。Subzero 只把 FreeHand 的设计应用到子代理层。

## 每个 Subzero 子代理的运行方式

- **约 200 词的纯描述性系统提示词。** 不包含工作流清单、编码规范或运行时提醒。
- **单一工具 `bash(command, timeout_s, description)`。** 由模型自行设置 1 到 86400 秒的超时时间，默认 120 秒。
- **可自编辑的 `transcript.json`。** 模型用 bash 自行删减或重组历史上下文，也可以插入 base64 图片在下一轮查看。无效 JSON 或断裂的工具调用配对会在本地被拒绝。如果模型 API 因编辑返回 HTTP 400，Subzero 会自动回滚到最后一次被接受的上下文。
- **逐轮 `[harness]` 计量行。** 每轮报告当前上下文大小、累计输入与缓存 Token、输出 Token、已知单价下的美元成本以及耗时。
- **按模型能力路由。** 默认 `auto` 策略让前沿模型运行 Subzero 循环。低阶模型（如 `gpt-6-sol`、`claude-sonnet-5-5`、`deepseek-v4.1-flash`）依据论文的能力反转结论，回退到宿主原生子代理或返回策略跳过提示。
- **会话目录完全隔离。** 每个子代理的上下文与溢出的工具输出都写在仓库之外，并行子代理不会互相覆盖，也不会污染 `git status`。

## 包结构

| 包 | 宿主 | 集成方式 |
| --- | --- | --- |
| [`@subzero/core`](./packages/core) | 全部宿主 | 共享的 FreeHand 循环、上下文校验与回滚、计量与模型策略 |
| [`@subzero/dsh`](./packages/dsh) | DeepSeek Harness | Cordis Bundle，注册 `subzero` Provider 与 `subagent_freehand` 工具，原生复用 DSH 的模型路由与 Shell 沙箱 |
| [`@subzero/pi`](./packages/pi) | Pi（`earendil-works/pi`） | 原生扩展，注册支持单任务与并行委派的 `subagent` 工具，并在 Pi TUI 中渲染原生子代理卡片（状态、实时计量、成本汇总，支持展开详情） |
| [`@subzero/mcp`](./packages/mcp) | 任意 MCP 宿主 | 基于官方 MCP SDK 的 stdio 服务，暴露 `delegate` 工具，支持 OpenAI Chat、OpenAI Responses 和 Anthropic Messages |
| [`@subzero/kimi`](./packages/kimi) | Kimi Code（`MoonshotAI/kimi-code`） | `kimi.plugin.json` 插件，包含 `freehand` 技能与子代理定义、将 `Agent`/`AgentSwarm` 无缝路由到 `@subzero/core` 的 `PreToolUse` 钩子，以及一键原子安装器 |
| [`@subzero/codex`](./packages/codex) | OpenAI Codex | `.codex-plugin/plugin.json` 原生插件，内嵌 `@subzero/mcp`，通过 `codex sandbox --permission-profile :workspace` 执行命令，并通过 `SessionStart` 钩子自动识别项目 `workdir` |

## 快速开始

1. 克隆仓库并构建所有包。

   ```bash
   git clone https://github.com/qybaihe/subzero.git
   cd subzero
   pnpm install
   pnpm -r build
   ```

2. 按你使用的宿主安装对应插件。

   - **DeepSeek Harness：** 打开 **Plugins → Add plugin**，选择 `./packages/dsh` 目录安装。让主代理调用 `subagent_freehand`，或按 [`packages/dsh/README.md`](./packages/dsh/README.md) 将 `standard` 预设的 `tool-subagent` 行改为 `provider: subzero`。
   - **Pi：** 运行 `pi install /absolute/path/to/subzero/packages/pi`。`subagent` 工具会在 Pi TUI 中渲染原生子代理卡片（按 `Ctrl+O` 展开任务、输出与 `[harness]` 计量行）。详见 [`packages/pi/README.md`](./packages/pi/README.md)。
   - **Kimi Code：** 运行 `node packages/kimi/scripts/install.mjs --route-agent` 并重启 Kimi Code（或执行 `/reload`）。内置的 `Agent` 和 `AgentSwarm` 调用会被自动路由到基于 `@subzero/core` 的 `mcp__subzero__delegate`。请在环境变量中配置 `SUBZERO_API_KEY` 或对应厂商的 API Key。详见 [`packages/kimi/README.md`](./packages/kimi/README.md)。
   - **OpenAI Codex：** 通过本地 marketplace 注册 `packages/codex` 并执行 `codex plugin add`，然后在 `/hooks` 菜单中信任 Subzero 的 `SessionStart` 钩子。该钩子会自动记录当前项目目录，调用 `delegate` 时无需手动传入 `workdir`。详见 [`packages/codex/README.md`](./packages/codex/README.md)。

## 安全边界

Subzero 不在子代理提示词中写安全规则，执行边界由宿主环境保证：

- DeepSeek Harness 通过 `ctx.shell` 执行子代理命令，并继承父会话的 `sandboxPolicy`。
- Codex 通过 `codex sandbox --permission-profile :workspace` 执行命令，并剔除名称含密钥特征的环境变量。
- Pi 和独立 MCP 服务以当前操作系统用户权限运行。处理不可信仓库时，请在容器或受限 worktree 中运行。

默认信任边界是用户级插件配置。在陌生仓库中启用信任前，请检查项目级的 `.pi/`、`.kimi-code/` 和 `.codex/` 配置文件。

## 验证

运行全仓检查。

```bash
pnpm -r typecheck
pnpm -r build
pnpm -r test
```

使用本地 Mock 模型服务，对真实的 `dsh` 无头模式以及交互式 Pi、Kimi Code TUI（通过真实伪终端驱动）运行端到端验证。

```bash
node scripts/verify-dsh-e2e.mjs
node scripts/verify-tui-e2e.mjs
```

关于 FreeHand、DeepSeek Harness、Pi、Kimi Code 和 Codex 的调研报告位于 [`research/`](./research) 目录。

## 致谢与许可证

Subzero 的设计改编自微软研究院的论文 *Freehand: The Bitter Lesson Comes to Agent Harnesses*（[arXiv:2612.02442](https://arxiv.org/abs/2612.02442)，[`microsoft/FreeHand`](https://github.com/microsoft/FreeHand)，MIT 协议）。Subzero 是面向子代理委派的独立 TypeScript 实现。

采用 [MIT 许可证](./LICENSE)。
