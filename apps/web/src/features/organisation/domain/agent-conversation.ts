import {
  MAX_AGENT_CHAT_MESSAGE_LENGTH,
  MAX_AGENT_CHAT_REPLY_LENGTH,
  type Id,
} from "@open-space/shared/domain";
import type { Creation, Timestamps } from "./entity";
import { conflict, invalid, type OrganisationError } from "./errors";
import { ok, type Result } from "./result";

// Discussion avec un agent (#329), distincte de celle du CEO : une conversation ouverte au plus par
// agent, les terminées sont conservées jusqu'à leur suppression ; tout disparaît avec l'agent.

export type AgentMessageAuthor = "user" | "agent";

export interface AgentConversation extends Timestamps {
  readonly id: Id;
  readonly agentId: Id;
  /** `null` : ouverte. */
  readonly endedAt: number | null;
  /** Numéro du dernier message (0 : aucun). */
  readonly lastSeq: number;
  readonly summary: string;
  readonly summarizedThrough: number;
}

export interface AgentMessage {
  readonly id: Id;
  readonly conversationId: Id;
  readonly seq: number;
  readonly author: AgentMessageAuthor;
  readonly content: string;
  /** Demande au bridge dont ce message est la réponse : enregistrement idempotent. */
  readonly requestId?: string;
  readonly createdAt: number;
}

export function startAgentConversation(agentId: Id, { id, now }: Creation): AgentConversation {
  return {
    id,
    agentId,
    createdAt: now,
    updatedAt: now,
    endedAt: null,
    lastSeq: 0,
    summary: "",
    summarizedThrough: 0,
  };
}

export const endAgentConversation = (
  conversation: AgentConversation,
  now: number,
): AgentConversation => ({ ...conversation, endedAt: now, updatedAt: now });

/** Ajoute un message rogné et borné selon l'auteur ; refusé dans une conversation terminée. */
export function appendAgentMessage(
  conversation: AgentConversation,
  { id, now }: Creation,
  input: { author: AgentMessageAuthor; content: string; requestId?: string },
): Result<{ conversation: AgentConversation; message: AgentMessage }, OrganisationError> {
  if (conversation.endedAt !== null) {
    return conflict("conversation_closed", "Cette conversation est terminée.");
  }
  const max = input.author === "user" ? MAX_AGENT_CHAT_MESSAGE_LENGTH : MAX_AGENT_CHAT_REPLY_LENGTH;
  const content = input.content.trim();
  if (content.length < 1 || content.length > max) {
    return invalid("content", `Le message doit contenir de 1 à ${max} caractères.`);
  }
  const seq = conversation.lastSeq + 1;
  return ok({
    conversation: { ...conversation, lastSeq: seq, updatedAt: now },
    message: {
      id,
      conversationId: conversation.id,
      seq,
      author: input.author,
      content,
      ...(input.requestId !== undefined && { requestId: input.requestId }),
      createdAt: now,
    },
  });
}
