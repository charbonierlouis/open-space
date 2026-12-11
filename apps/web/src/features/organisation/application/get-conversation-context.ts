import type { Id } from "@open-space/shared/domain";
import { buildContextWindow } from "../domain/conversation-context";
import type { ConversationMessage } from "../domain/conversation";
import type { OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { OrganisationUnitOfWork } from "./ports";

export interface ConversationContext {
  readonly conversationId: Id | null;
  readonly summary: string | null;
  /** Du plus ancien au plus récent. */
  readonly messages: readonly ConversationMessage[];
}

/**
 * Requête : ce qu'on envoie au CEO à chaque message, le résumé des plus anciens et les N derniers en
 * clair. Lecture seule : le résumé est tenu à jour à l'écriture.
 */
export class GetConversationContext {
  constructor(private readonly uow: OrganisationUnitOfWork) {}

  execute(): Promise<Result<ConversationContext, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const conversation = await tx.conversations.getActive();
      if (!conversation) return ok({ conversationId: null, summary: null, messages: [] });
      const unsummarized = await tx.conversationMessages.listAfter(
        conversation.id,
        conversation.summarizedThrough,
      );
      return ok({
        conversationId: conversation.id,
        ...buildContextWindow(conversation, unsummarized),
      });
    });
  }
}
