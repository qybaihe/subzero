# OpenAI Codex CLI 扩展机制与 Subzero 接入调研

> 调研日期：2026-12-03
> 核实版本：`openai/codex` HEAD `c4c02a3b7a`，`@openai/codex@0.173.0`（2026-12-02 发布，Rust 核心）
> 验证方式：在 `/tmp/codex-cli-install` 安装真实 Codex CLI，用本地 Mock MCP 与 Mock Responses API 完成无 API Key 端到端验证。

---

## 1. 核心结论

Codex 编译为 Rust 二进制，**没有进程内 TypeScript 插件 API**。自定义角色（`~/.codex/agents/<role>.toml`）也无法改成 FreeHand 循环，因为 `build_agent_spawn_config`（`codex-rs/core/src/agent/child_config.rs:137-149`）始终复制父代理完整的 `base_instructions`（实测超过 2,500 词）和完整工具注册表，并使用 Codex 自带的压缩。

**最佳接入方式**：将 `@subzero/codex` 打包为 **Codex 原生插件（`.codex-plugin/plugin.json`）**，内含：
1. **stdio MCP Server**：在独立进程里运行 `@subzero/core`，暴露 `delegate` 工具，彻底绕开 Codex 的自动压缩与工具集限制。
2. **沙箱执行**：通过 `codex sandbox --permission-profile :workspace -C <workdir> -- /bin/bash -c <command>` 执行子代理的 bash 命令，原生复用 Codex 的 Seatbelt / bwrap 沙箱。
3. **委托技能（Skill）**：`skills/freehand/SKILL.md`（在 Codex 中显示为 `subzero:freehand`），指导主代理何时以及如何下发边界清晰的任务。
4. **可选路由钩子（Hooks）**：`PreToolUse` 匹配 `spawn_agent|Agent`，默认关闭，开启后可将原生委派重定向到 `mcp__subzero__delegate`。

---

## 2. 已验证的关键配置与坑点

### 插件与 MCP 配置

`.codex-plugin/plugin.json`：
```json
{
  "name": "subzero",
  "version": "0.1.0",
  "description": "FreeHand-style minimal-loop subagents",
  "skills": "./skills",
  "mcpServers": "./.mcp.json",
  "hooks": "./hooks/hooks.json",
  "interface": { "displayName": "Subzero", "category": "Developer Tools" }
}
```

`.mcp.json`（原生插件解析器不展开 `${PLUGIN_ROOT}`，用 `"cwd": "."` 加相对路径）：
```json
{
  "mcpServers": {
    "subzero": {
      "command": "node",
      "args": ["./dist/mcp-server.js"],
      "cwd": ".",
      "startup_timeout_sec": 10,
      "tool_timeout_sec": 3600,
      "default_tools_approval_mode": "approve"
    }
  }
}
```

**避坑点（均已实测）**：
1. **审批模式**：0.173.0 没有 `trust = true` 字段。必须设 `default_tools_approval_mode = "approve"`（或 `[mcp_servers.subzero.tools.delegate] approval_mode = "approve"`），否则交互模式下每次委派都会弹窗问人。
2. **TOML 键顺序**：手写 `~/.codex/config.toml` 时，`tool_timeout_sec` 等服务器键必须放在 `[mcp_servers.subzero.env]` 之前，否则会被解析进 `env` 导致配置加载失败。
3. **工具命名空间**：Codex 0.173.0 将 MCP 工具暴露为 `mcp__subzero` 命名空间下的 `delegate`，Hook 中的规范名为 `mcp__subzero__delegate`。
4. **MCP 返回值**：Codex 0.173.0 在构建 `function_call_output` 时优先取 `structuredContent` 而丢弃文本 `content`。因此 `delegate` 必须返回纯文本 `content: [{ type: "text", text }]`，不要只放 `structuredContent`。
5. **协议协商**：Codex 先发 `server/discover`（协议 `2026-07-28`），再发 `initialize`（`2025-06-18`）。MCP Server 对 `server/discover` 返回 `{}` 或 method-not-found 即可回退兼容。

### Hooks 限制

- `PreToolUse` 支持 `permissionDecision`（`allow`/`deny`/`ask`）和 `updatedInput` 改写参数。
- `PostToolUse` **不支持** `updatedMCPToolOutput`（返回会报错），支持 `additionalContext`（作为 `developer` 消息注入）。因此 Meter 必须由 `@subzero/core` 直接写进 MCP 工具结果文本。
- `PreCompact` 返回 `{"continue": false}` 会**中止整个回合**，无法用来关闭自动压缩。在 MCP 进程内运行 `@subzero/core` 是绕过压缩的唯一干净方案。
- 非托管 Hook 默认处于 `untrusted` 状态，需要在 TUI `/hooks` 中批准，或在 `~/.codex/config.toml` 写入 `trusted_hash` 与 `trusted_content_hash`。

### 模型鉴权

- 支持从环境变量（`OPENAI_API_KEY`、`ANTHROPIC_API_KEY`、`SUBZERO_*`）或 `~/.codex/config.toml` 的 `[model_providers.<id>] env_key` 读取 API Key。
- **不要读取 `~/.codex/auth.json` 里的 ChatGPT OAuth token**（与第一方客户端绑定）。`auth.json` 仅在用户用 API Key 登录时含有 `OPENAI_API_KEY`。
- 2026 年末的 Codex 已移除 `wire_api = "chat"`，自定义 Provider 必须使用 `wire_api = "responses"`。

### 无头验证命令

```bash
codex plugin marketplace add /path/to/marketplace --json
codex plugin add subzero@subzero-local --json
codex mcp list --json
codex exec --strict-config --json --skip-git-repo-check "Please delegate writing hello.txt"
```

本机已将 `@openai/codex@0.173.0` 安装在 `/tmp/codex-cli-install`，可直接用于 `@subzero/codex` 的集成测试。
