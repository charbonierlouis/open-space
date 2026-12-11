import { endConversation, startConversation, type Conversation } from "../domain/conversation";
import type { OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";

/**
 * Cas d'usage : « Nouvelle conversation ». Termine la conversation ouverte (conservée) et en ouvre une
 * vide : le contexte du CEO repart de zéro. Si la conversation ouverte est déjà vide, elle est
 * renvoyée telle quelle (pas de conversations vides en cascade).
 */
export class StartNewConversation {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(): Promise<Result<Conversation, OrganisationError>> {
    return this.uow.run(async (tx) => {
      await tx.conversations.lockActivation();
      const active = await tx.conversations.getActiveForUpdate();
      if (active && active.lastSeq === 0) return ok(active);
      const now = this.clock.now();
      if (active) await tx.conversations.save(endConversation(active, now));
      const fresh = startConversation({ id: this.ids.newId(), now });
      await tx.conversations.save(fresh);
      return ok(fresh);
    });
  }
}
