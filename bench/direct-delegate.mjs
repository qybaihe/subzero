import { readFileSync, writeFileSync } from "node:fs";

export const name = "subzero-bench-driver";
export const inject = ["agents", "subagents", "llm"];

const KIMI_K31_PRO_PRICES_PER_M = {
  input: 2.0,
  cachedInput: 0.2,
  cacheWrite: 2.0,
  output: 10.0,
};

export function apply(ctx) {
  const provider = process.env.SUBZERO_BENCH_PROVIDER;
  const workdir = process.env.SUBZERO_BENCH_WORKDIR;
  const promptFile = process.env.SUBZERO_BENCH_PROMPT_FILE;
  const outFile = process.env.SUBZERO_BENCH_OUT;
  const model = process.env.SUBZERO_BENCH_MODEL ?? "kth/kimi-k3.1-pro";
  const effort = process.env.SUBZERO_BENCH_EFFORT ?? "high";
  const modelProvider = process.env.SUBZERO_BENCH_MODEL_PROVIDER ?? "magpie";

  let childId;
  let launched = false;
  let modelCalls = 0;
  const usage = {
    uncachedInputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 0,
  };
  const startedAt = performance.now();

  ctx.on("llm/stream", (options, next) => {
    const matches = childId !== undefined && options.sessionId === childId;
    const stream = next();
    if (!matches) {
      return stream;
    }
    return (async function* () {
      for await (const chunk of stream) {
        if (chunk.type === "usage" && chunk.usage) {
          modelCalls += 1;
          usage.uncachedInputTokens += chunk.usage.inputTokens ?? 0;
          usage.cacheReadTokens += chunk.usage.cacheReadTokens ?? 0;
          usage.cacheWriteTokens += chunk.usage.cacheWriteTokens ?? 0;
          usage.outputTokens += chunk.usage.outputTokens ?? 0;
        }
        yield chunk;
      }
    })();
  });

  ctx.on("agent/created", ({ agent, source }) => {
    if (launched || source === "subagent") {
      return;
    }
    launched = true;
    setImmediate(async () => {
      try {
        const prompt = readFileSync(promptFile, "utf8");
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 900_000);
        const activation = await ctx.subagents.startActivation({
          provider,
          label: "delegated-task",
          prompt: [{ type: "text", text: prompt }],
          parent: agent,
          cwd: workdir,
          agentOptions: {
            provider: modelProvider,
            model,
            reasoningEffort: effort,
          },
          delivery: "caller",
          signal: controller.signal,
        });
        childId = activation.childId;
        const result = await activation.result;
        clearTimeout(timeout);
        await new Promise((resolve) => setTimeout(resolve, 400));
        const wallMs = performance.now() - startedAt;
        const totalInputTokens =
          usage.uncachedInputTokens + usage.cacheReadTokens + usage.cacheWriteTokens;
        const costUsd =
          (usage.uncachedInputTokens * KIMI_K31_PRO_PRICES_PER_M.input +
            usage.cacheReadTokens * KIMI_K31_PRO_PRICES_PER_M.cachedInput +
            usage.cacheWriteTokens * KIMI_K31_PRO_PRICES_PER_M.cacheWrite +
            usage.outputTokens * KIMI_K31_PRO_PRICES_PER_M.output) /
          1_000_000;
        const summary = (result.output ?? [])
          .filter((block) => block.type === "text")
          .map((block) => block.text)
          .join("\n");
        writeFileSync(
          outFile,
          JSON.stringify(
            {
              provider,
              model,
              effort,
              childId: activation.childId,
              stopReason: result.stopReason,
              diagnostic: result.diagnostic,
              summary,
              modelCalls,
              usage: {
                ...usage,
                totalInputTokens,
                totalTokens: totalInputTokens + usage.outputTokens,
                costUsd,
              },
              wallMs,
            },
            null,
            2,
          ),
        );
        process.stdout.write("SUBZERO_RUN_COMPLETE\n");
        process.exit(0);
      } catch (error) {
        writeFileSync(
          outFile,
          JSON.stringify({ provider, error: String(error?.stack ?? error), wallMs: performance.now() - startedAt }),
        );
        process.exit(1);
      }
    });
  });
}
