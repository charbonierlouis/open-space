import type { Id } from "@open-space/shared/domain";
import { declineMessageProposal, type ConversationMessage } from "../domain/conversation";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { Clock, OrganisationUnitOfWork } from "./ports";

/**
 * Cas d'usage : « Non merci ». La proposition (tâche, routine ou recrutement) est refusée, rien n'est créé. Refuser de nouveau
 * est sans effet ; revenir sur une proposition acceptée est refusé (`proposal_decided`).
 */
export class DeclineTaskProposal {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly clock: Clock,
  ) {}

  execute(input: {
    readonly messageId: Id;
  }): Promise<Result<ConversationMessage, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const message = await tx.conversationMessages.getForUpdate(input.messageId);
      if (!message?.proposal) return notFound("Proposition introuvable.");
      if (message.proposal.decision.status === "declined") return ok(message);
      const declined = declineMessageProposal(message, this.clock.now());
      if (!declined.ok) return declined;
      await tx.conversationMessages.save(declined.value);
      return ok(declined.value);
    });
  }
}
