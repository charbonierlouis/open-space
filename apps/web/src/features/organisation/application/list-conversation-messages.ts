import { invalid, type OrganisationError } from "../domain/errors";
import type { Conversation, ConversationMessage } from "../domain/conversation";
import { ok, type Result } from "../domain/result";
import type { OrganisationUnitOfWork } from "./ports";

export const DEFAULT_CONVERSATION_PAGE = 30;
export const MAX_CONVERSATION_PAGE = 100;

export interface ConversationPage {
  /** La conversation ouverte ; `null` tant que l'utilisateur n'a rien écrit. */
  readonly conversation: Conversation | null;
  /** Du plus récent au plus ancien. */
  readonly messages: readonly ConversationMessage[];
  /** À passer en `before` pour la page des messages plus anciens ; `null` : il n'y en a plus. */
  readonly nextBefore: number | null;
  /** Réponses du CEO que l'utilisateur n'a pas encore vues (badge du bouton « Messages »). */
  readonly unreadCount: number;
}

const EMPTY: ConversationPage = {
  conversation: null,
  messages: [],
  nextBefore: null,
  unreadCount: 0,
};

/** Requête : l'historique de la conversation ouverte, paginé du plus récent au plus ancien. */
export class ListConversationMessages {
  constructor(private readonly uow: OrganisationUnitOfWork) {}

  execute(query: {
    readonly before?: number;
    readonly limit?: number;
  }): Promise<Result<ConversationPage, OrganisationError>> {
    const limit = query.limit ?? DEFAULT_CONVERSATION_PAGE;
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_CONVERSATION_PAGE) {
      return Promise.resolve(
        invalid("limit", `La taille de page doit être un entier de 1 à ${MAX_CONVERSATION_PAGE}.`),
      );
    }
    if (query.before !== undefined && (!Number.isInteger(query.before) || query.before < 1)) {
      return Promise.resolve(invalid("before", "Le repère de page doit être un entier positif."));
    }
    return this.uow.run(async (tx) => {
      const conversation = await tx.conversations.getActive();
      if (!conversation) return ok(EMPTY);
      // Un message de plus que demandé : il dit s'il reste des messages plus anciens.
      const found = await tx.conversationMessages.listBefore(conversation.id, {
        before: query.before,
        limit: limit + 1,
      });
      const messages = found.slice(0, limit);
      return ok({
        conversation,
        messages,
        nextBefore: found.length > limit ? messages[messages.length - 1]!.seq : null,
        unreadCount: await tx.conversationMessages.countCeoAfter(
          conversation.id,
          conversation.lastReadSeq,
        ),
      });
    });
  }
}
