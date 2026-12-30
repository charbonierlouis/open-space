import type { Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { mapSdkMessage, type RateLimitState } from "./sdk-message-mapper";

export type SdkResultMessage = Extract<SDKMessage, { type: "result" }>;

export interface ReplyStreamHooks {
  onText(text: string): void;
  /** Erreur à lever quand la limite d'utilisation de Claude est atteinte. */
  usageLimitError(): Error;
  /** Observe chaque message du fil principal avant son traitement (peut lever). */
  inspect?(message: SDKMessage): void;
}

/** Texte des blocs `text` d'un message d'assistant (la réflexion et les appels d'outil sont ignorés). */
function textOf(message: Extract<SDKMessage, { type: "assistant" }>): string {
  return (message.message.content as unknown as Array<Record<string, unknown>>)
    .filter((block) => block.type === "text" && typeof block.text === "string")
    .map((block) => block.text as string)
    .join("");
}

/** Message du fil principal (pas d'un sous-agent). */
const isMainThread = (message: SDKMessage): boolean =>
  !("parent_tool_use_id" in message) ||
  message.parent_tool_use_id === null ||
  message.parent_tool_use_id === undefined;

/**
 * Relaie le texte d'une réponse au fil de l'eau (flux partiel, à défaut message complet), un nouveau
 * tour de parole étant séparé du précédent par un paragraphe. Rend le message de résultat.
 */
export async function relayReply(
  q: Query,
  hooks: ReplyStreamHooks,
): Promise<{ result: SdkResultMessage; emitted: boolean }> {
  const rateLimits: RateLimitState = {};
  /** Début d'un tour de parole : le texte suivant est séparé du précédent par un paragraphe. */
  let newTurn = true;
  let emitted = false;
  /** Le tour en cours a déjà été relayé par le flux partiel. */
  let streamed = false;
  const relay = (text: string) => {
    if (text === "") return;
    hooks.onText(newTurn && emitted ? `\n\n${text}` : text);
    newTurn = false;
    emitted = true;
  };

  for await (const message of q) {
    if (
      mapSdkMessage(message, rateLimits).some(
        (m) => m.kind === "failed" && m.reason === "usage_limit",
      )
    ) {
      throw hooks.usageLimitError();
    }
    if (!isMainThread(message)) continue;
    hooks.inspect?.(message);
    if (message.type === "stream_event") {
      const event = message.event as { type?: string; delta?: { type?: string; text?: unknown } };
      if (event.type === "message_start") {
        newTurn = true;
        streamed = false;
      } else if (
        event.type === "content_block_delta" &&
        event.delta?.type === "text_delta" &&
        typeof event.delta.text === "string"
      ) {
        relay(event.delta.text);
        streamed = true;
      }
    } else if (message.type === "assistant") {
      if (!streamed) relay(textOf(message));
      newTurn = true;
      streamed = false;
    } else if (message.type === "result") {
      return { result: message, emitted };
    }
  }
  throw new Error("la session s'est terminée sans résultat");
}
