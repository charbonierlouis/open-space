import { MAX_AGENT_CHAT_MESSAGE_LENGTH } from "@open-space/shared/domain";
import type { AgentChatState, AgentExchange } from "../application/agent-chat";
import {
  describeAgentChatFailure,
  type AgentChatAccess,
  type AgentChatConversation,
} from "../domain/agent-chat";
import { characterCounter, type ChatComposerView } from "./chat-composer-view";

// Modèles de vue de la discussion avec un agent (#404) : fonctions pures.

export type AgentChatScreen = "loading" | "error" | "empty" | "conversation" | "history";

export function agentChatScreen(state: AgentChatState): AgentChatScreen {
  if (state.history !== null) return "history";
  if (state.messages.length > 0 || state.exchange !== null) return "conversation";
  if (state.load === "error") return "error";
  return state.load === "ready" ? "empty" : "loading";
}

/** Dernier message de l'utilisateur sans réponse (page rechargée) : il faut pouvoir le renvoyer. */
export const needsAgentResend = (state: AgentChatState): boolean =>
  state.exchange === null && state.viewing === null && state.messages.at(-1)?.author === "user";

export type AgentExchangeView =
  | { readonly kind: "typing"; readonly label: string }
  | { readonly kind: "streaming"; readonly label: string; readonly text: string }
  | {
      readonly kind: "failed";
      readonly message: string;
      readonly retryLabel: string;
      readonly text: string | null;
    };

export function agentExchangeView(
  exchange: AgentExchange | null,
  name: string,
): AgentExchangeView | null {
  if (!exchange) return null;
  if (exchange.phase === "failed") {
    return {
      kind: "failed",
      message: describeAgentChatFailure(exchange.reason, name),
      retryLabel: exchange.reason === "not_saved" ? "Enregistrer à nouveau" : "Réessayer",
      text: exchange.text ?? null,
    };
  }
  const label = `${name} répond…`;
  return exchange.phase === "writing" && exchange.text
    ? { kind: "streaming", label, text: exchange.text }
    : { kind: "typing", label };
}

export function agentComposerView({
  text,
  name,
  access,
  writing,
}: {
  text: string;
  name: string;
  access: AgentChatAccess;
  writing: boolean;
}): ChatComposerView {
  const length = text.trim().length;
  const overLimit = length > MAX_AGENT_CHAT_MESSAGE_LENGTH;
  const disabled = access.kind !== "available";
  return {
    disabled,
    canSend: !disabled && !writing && !overLimit && length > 0,
    overLimit,
    placeholder: disabled ? access.reason : `Posez une question à ${name}`,
    counter: characterCounter(length, MAX_AGENT_CHAT_MESSAGE_LENGTH),
  };
}

export function conversationLabel(conversation: AgentChatConversation, timeZone: string): string {
  const at = new Intl.DateTimeFormat("fr-FR", {
    timeZone,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(conversation.createdAt);
  return conversation.endedAt === null ? `Conversation en cours (${at})` : `Conversation du ${at}`;
}
