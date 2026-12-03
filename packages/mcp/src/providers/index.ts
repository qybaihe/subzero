import type { ModelRequest, ModelResponse } from "@subzero/core";
import type { ResolvedModelConfig } from "../config.js";
import type { FetchLike } from "../http.js";
import { callAnthropic } from "./anthropic.js";
import { callOpenAiChat } from "./openai-chat.js";
import { callOpenAiResponses } from "./openai-responses.js";

export { callAnthropic, toAnthropicMessages } from "./anthropic.js";
export { callOpenAiChat, toChatMessages } from "./openai-chat.js";
export { callOpenAiResponses, toResponsesInput } from "./openai-responses.js";

export type CallModel = (request: ModelRequest) => Promise<ModelResponse>;

export function createCallModel(config: ResolvedModelConfig, fetchImpl?: FetchLike): CallModel {
  return (request) => {
    switch (config.provider) {
      case "openai-chat":
        return callOpenAiChat(config, request, fetchImpl);
      case "openai-responses":
        return callOpenAiResponses(config, request, fetchImpl);
      case "anthropic":
        return callAnthropic(config, request, fetchImpl);
      default: {
        const _exhaustive: never = config.provider;
        return _exhaustive;
      }
    }
  };
}
