import type { Id } from "@open-space/shared/domain";
import type {
  AgentChatContext,
  AgentChatConversation,
  AgentChatMessage,
} from "../domain/agent-chat";
import type { Result } from "../domain/result";
import type { CompanyApiFailure } from "./company-api";

export interface AgentHistoryPage {
  readonly conversationId: Id | null;
  /** Du plus ancien au plus récent. */
  readonly messages: readonly AgentChatMessage[];
  readonly nextBefore: number | null;
}

type Outcome<T> = Promise<Result<T, CompanyApiFailure>>;

/** Port sortant : les conversations d'un agent, vues du navigateur (#403). */
export interface AgentConversationApi {
  history(agentId: Id, query?: { conversationId?: Id; before?: number }): Outcome<AgentHistoryPage>;
  list(agentId: Id): Outcome<{ conversations: readonly AgentChatConversation[] }>;
  context(agentId: Id): Outcome<AgentChatContext>;
  send(agentId: Id, content: string): Outcome<AgentChatMessage>;
  recordReply(
    agentId: Id,
    draft: { conversationId: Id; requestId: string; content: string },
  ): Outcome<AgentChatMessage>;
  startNew(agentId: Id): Outcome<null>;
  remove(agentId: Id, conversationId: Id): Outcome<null>;
}
