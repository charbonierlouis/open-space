import { invalid, type OrganisationError } from "../domain/errors";
import { markConversationRead } from "../domain/conversation";
import { ok, type Result } from "../domain/result";
import type { Clock, OrganisationUnitOfWork } from "./ports";

/**
 * Cas d'usage : l'utilisateur a vu les messages (la fenêtre est ouverte) jusqu'à `upToSeq`, ou tous
 * si absent. Le « lu » est stocké côté serveur, avec la conversation : le badge est le même sur tous
 * les appareils et survit au rechargement de la page.
 */
export class MarkConversationRead {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly clock: Clock,
  ) {}

  execute(input: {
    readonly upToSeq?: number;
  }): Promise<Result<{ unreadCount: number }, OrganisationError>> {
    const { upToSeq } = input;
    if (upToSeq !== undefined && (!Number.isInteger(upToSeq) || upToSeq < 0)) {
      return Promise.resolve(invalid("upToSeq", "Le repère doit être un entier positif ou nul."));
    }
    return this.uow.run(async (tx) => {
      const conversation = await tx.conversations.getActiveForUpdate();
      if (!conversation) return ok({ unreadCount: 0 });
      const read = markConversationRead(
        conversation,
        upToSeq ?? conversation.lastSeq,
        this.clock.now(),
      );
      if (read !== conversation) await tx.conversations.save(read);
      return ok({
        unreadCount: await tx.conversationMessages.countCeoAfter(read.id, read.lastReadSeq),
      });
    });
  }
}
