import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import type { TaskUsage } from "@open-space/shared/domain";

export type ResultMessage = Extract<SDKMessage, { type: "result" }>;

/** Consommation d'une session lue sur son message `result` ; `undefined` si le SDK ne l'a pas fournie. */
export function usageOf(message: ResultMessage): TaskUsage | undefined {
  if (!message.usage) return undefined;
  return {
    inputTokens: message.usage.input_tokens ?? 0,
    outputTokens: message.usage.output_tokens ?? 0,
    cacheReadInputTokens: message.usage.cache_read_input_tokens ?? 0,
    cacheCreationInputTokens: message.usage.cache_creation_input_tokens ?? 0,
    costUsd: message.total_cost_usd ?? 0,
    durationMs: message.duration_ms ?? 0,
    numTurns: message.num_turns ?? 0,
  };
}
