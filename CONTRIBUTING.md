# Contributing to Subzero

Subzero is a pnpm monorepo. All host adapters share the minimal subagent loop in `packages/core`.

## Development setup

1. Install Node.js `>=22.19.0` and `pnpm`.
2. Install dependencies and build every package.

   ```bash
   pnpm install
   pnpm -r build
   ```

3. Run the full verification suite.

   ```bash
   pnpm run check
   node scripts/verify-dsh-e2e.mjs
   node scripts/verify-tui-e2e.mjs
   ```

## Repository layout

- `packages/core`: host-neutral loop, transcript validation and rollback, meter, model capability policy, and environment scrubbing.
- `packages/dsh`: DeepSeek Harness Cordis bundle.
- `packages/pi`: Pi extension and native `pi-tui` renderers.
- `packages/mcp`: shared stdio MCP server and OpenAI/Anthropic wire adapters.
- `packages/kimi`: Kimi Code plugin, routing hook, and installer.
- `packages/codex`: OpenAI Codex plugin, `codex sandbox` executor, and session workdir resolution.
- `.agents/skills/verify-subzero`: verification skill and feature map. Keep it updated when you change user-visible behavior.

## Pull request guidelines

- Keep changes scoped to one verifiable unit per commit.
- Parse external inputs (JSON files, environment variables, LLM responses, hook payloads) with Zod at the boundary. Do not add `any` types or unchecked `as` casts.
- Write behavior tests that fail when the user-visible contract breaks, not tests tied to private helpers.
- Preserve host sandbox boundaries. Never weaken a sandbox check or silently fall back to an unsafe directory to make a test pass.
- Update `CHANGELOG.md` under `Unreleased` for user-facing changes.

## Reporting issues

Include your host name and version, Node.js version, operating system, the exact command or prompt you ran, and any relevant `[harness]` meter or error output. Redact API keys before attaching logs.
