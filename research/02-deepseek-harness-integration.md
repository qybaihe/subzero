# DeepSeek Harness (DSH) Subagent 架构与插件切入点调研

> 调研对象：本机安装的 `@deepseek-ai/dsh@0.2.2-rc.5`（Desktop `app.asar` 内源码，只读审计）
> 调研日期：2026-12-03

---

## 1. DSH 现有 Subagent 机制

### 1.1 核心服务：`ctx.subagents`（`@deepseek-ai/dsh-subagent`）

Provider 接口定义在 `dsh-subagent/src/types.ts:321`：

```ts
interface SubagentProvider {
  readonly name: string
  readonly capabilities: SubagentCapabilities // { agentOptions, agentPreset, outputSchema, depthLimit }
  readonly inheritsParentContext: boolean
  readonly agentRouteDefaults?: Readonly<{ provider: string; model: string }>
  start?(request: ResolvedSubagentStartRequest): Promise<SubagentRun>
  prepareContinuable?(request: ContinuableCreateRequest): Promise<ContinuableCreateSpec>
}
```

**两条截然不同的执行路径**（`dsh-subagent/src/index.ts:279`）：
1. **本地可续聊路径（实现 `prepareContinuable`）**：由 `SubagentManager.startLocal()` 创建持久的 DSH `Session`，支持 `send_message` 追问/ steering、冷恢复（cold resume）、在 DSH Web UI 的子代理目录中浏览完整对话。
2. **外部一次性路径（只实现 `start`）**：由 `SubagentManager.startExternal()` 创建一次性 `SubagentRun`（`{ id, result, dispose() }`），不支持后续消息。

内置 Provider：
- `spawn`（`dsh-subagent-spawn-in-process`）：`prepareContinuable()` 返回 `{}`，全新子代理。
- `fork`（`dsh-subagent-fork-in-process`）：截取父会话到最后一个 `turn/end` 的事件前缀作为种子。

### 1.2 子代理继承了什么？（`dsh-subagent/src/manager.ts` & `child-agent.ts`）

- **Agent Loop**：本地路径**固定使用** `ReactLoopAgent`（`dsh-agent-loop`），没有 per-child 的 Loop 类配置项。
- **工具 / 系统提示词 / 压缩**：通过 `applyChildComposition()`（`child-agent.ts:187`）挂载 Agent Preset 或继承父 Preset，然后应用 `toolFilter` 和 persona 前缀。
- **权限**：`child-agent.ts:249` 将子代理的 `approval/policy` 固定为 `'never'`（子代理内无法弹窗问用户），并继承父会话的沙箱模式（`sandbox/mode`）。
- **默认限制**：每个子代理树默认最多 **8 个活跃子代理**，默认最大递归深度 `maxDepth = 1`。

### 1.3 模型侧工具：`subagent`（`@deepseek-ai/dsh-tool-subagent`）

- 参数：`description`、`prompt`、`name`、`cwd`、`agent_preset`、`provider`/`model`/`reasoning_effort`（需开启 `modelSelection`）。
- **后台激活制**：调用后立即返回 `started subagent <name>`，子代理在后台运行，完成后以通知形式把最终答案发回父代理。

---

## 2. 实现 FreeHand 式 Subagent 的三个切入点

### 方案 A：进程内专用 Preset + 上下文表面替换（原生体验最好）

利用 DSH 现有的 `ReactLoopAgent`，但通过 Preset 隔离和事件钩子把它“改造”成 FreeHand：

1. **专用 Preset（`id: 'freehand'`）**：
   - `@deepseek-ai/dsh-persona`：`{ prefix: '<200词描述性Prompt>', complete: true, includeRuntimeContext: false }`（`complete: true` 确保它是唯一的系统提示词段落，`dsh-system-prompt/src/index.ts:660`）。
   - `@deepseek-ai/dsh-tool-bash`：只保留 `bash` 工具（或用 `agentCtx.tools.restrict({ allow: ['bash'] })`）。
   - 在 `cordis:group` 中设置 `isolate: { compaction: true }`，挂载自定义的 `FreehandCompactionEngine`（禁用 80% 自动摘要，改为模型驱动）。
   - 挂载一个小的 Preset 级插件，监听 `agent/pre-step` / `tools/post-execute` 注入每轮 Meter 状态行。
2. **模型自编辑上下文（不破坏持久化日志）**：
   - DSH 的 `dsh-session` 支持 **Surface Replacement**（`dsh-session/src/surface.ts:329`）：追加一个带 `surfaceOp: { op: 'replace', startSeq, endSeq }` 和 `sourceEventSeqs` 的 `user/message`，即可让 `session.deriveMessages()` 在后续请求中隐藏被替换的历史节点，而底层 JSONL 日志完整保留！
   - 或者使用 `ctx.sessions.registerMessageProjection()`（`dsh-session/src/index.ts:1161`）将插件自定义事件纯函数式地投影为消息重写。
3. **每轮 Meter**：通过 `ctx.sessionProjections` 读取 `tokenUsage` / `contextPressure`，或用 `dsh-token-meter/src/turn-usage.ts:178` 的 `deriveTurnTokenUsage(events)` 计算每轮精确用量（注意：DSH 核心只有 Token 计数，没有美元成本服务，需插件自行按模型单价换算）。

- **优点**：子代理是本地 Session，支持 `send_message` 续聊，Web UI 原生显示子代理对话和 Token 统计。
- **缺点**：仍然跑在 `ReactLoopAgent` 里（某些循环行为需通过钩子约束），且 Surface Replacement 有一系列配对不变量需要维护。

### 方案 B：自定义 `SubagentProvider.start()` + 进程内极简循环

- 实现 `SubagentProvider.start()`，在插件内部直接调用 `ctx.llm.stream()` / `ctx.llm.prepareCall()`，只暴露一个基于 `ctx.shell.execute()` 的 `bash` 工具，在内存中维护可编辑的 `items` 数组（完全复刻 FreeHand 的 `load_transcript_if_edited` + `last_good` 回滚逻辑）。
- 返回 `subprocessRunHandle({ id: randomUUID(), result: settleRunResult(...), ... })`（`dsh-subagent/src/out-of-process.ts`）。
- **优点**：完全掌控循环、上下文编辑、Meter 和回滚，100% 还原 FreeHand 行为；直接复用宿主的 LLM 路由和 Shell 沙箱。
- **缺点**：在 DSH 目录中属于 `mode: 'external'`，一次性运行，默认没有本地子会话的 UI 标签页和 `send_message` 续聊（除非自己维护影子 Session 或自定义 UI）。

### 方案 C：外部 `freehand` CLI / Python 运行时桥接

- 实现 `SubagentProvider.start()`，用 `ctx.subprocess.spawn()` 启动 `freehand -p - --json`（或直接运行 FreeHand 的 `runtime/agent.py`）。
- 解析 stdout 的 JSONL 事件流（`tool_start` / `tool_end` / `context_edit` / `result`），映射为 `SubagentResult`。
- 使用 `scrubbedParentEnv()`（自动剔除 `KEY|PASSWORD|SECRET|TOKEN|DSH_*`）+ 显式注入所需 API Key，配合 `settleRunResult` 和 `subprocessRunHandle` 管理进程生命周期。
- **优点**：进程级隔离，零 TS 重写成本，直接复用微软官方运行时（含原生 `transcript.json` 自编辑）。
- **缺点**：依赖 Python3 或 `freehand` 可执行文件；API Key/模型路由需要在宿主和 FreeHand 之间做映射；在 DSH UI 中同样是一次性外部节点，需要额外工作展示过程。

---

## 3. DSH 开发的关键避坑点

1. **Preset 服务隔离**：Preset 内挂载任何 Cordis `Service`（如自定义 `compaction`）必须包在 `cordis:group` 里并声明 `isolate: { <serviceName>: true }`，否则激活直接报错（`dsh-agent-preset-registry/src/mount.ts:69`）。
2. **全局 `llm/stream` 拦截**：`llm/stream` 是全局 waterfall（不按 scope 过滤），必须按 `options.sessionId` 和 `isAgentLoopRequest(options)` 过滤；且 Loop 构建的请求是深冻结的，不可直接修改。
3. **会话事件类型限制**：不能随便 `session.append('my/event', ...)`，持久化层重新打开日志时会因未知事件类型拒绝加载（`known-event-types.ts:8`）。
4. **Surface Replacement 不变量**：
   - `sourceEventSeqs` 必须覆盖所有被遮蔽节点；
   - `tool/call` 与 `tool/result` 必须保持配对平衡（`dsh-compaction/src/tool-pairing.ts`）；
   - `tool/result` 只能单节点替换 `content`（`surface.ts:455`）；
   - 替换点之后会导致 Provider 的 KV Cache 前缀失效。
5. **作用域与卸载**：在 `agent/created` 或 `subagent/start` 中往 `agent.ctx` 挂监听时，必须把 disposer 也放进插件自己的 `ctx.effect()`，否则插件热卸载时监听不会自动清理。
6. **外部子代理的 UI 短板**：只实现 `start()` 的外部子代理在 `dsh-client-ui-subagent` 中只是不可点击的叶子节点，没有运行状态、Token 数和耗时显示，除非额外做 UI 投影。
