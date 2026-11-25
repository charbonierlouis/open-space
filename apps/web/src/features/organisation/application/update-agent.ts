import type { Id } from "@open-space/shared/domain";
import { updateAgent, type Agent, type AgentDraft } from "../domain/agent";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";

/** Cas d'usage : modifier la configuration d'un agent (le bureau change par `MoveAgent`). */
export class UpdateAgent {
  // `ids` n'est pas utilisé (pas de journal) : la signature reste celle des cas d'usage d'écriture.
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    _ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(agentId: Id, changes: Partial<AgentDraft>): Promise<Result<Agent, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const agent = await tx.agents.getForUpdate(agentId);
      if (!agent) return notFound("Agent introuvable.");
      const updated = updateAgent(agent, changes, this.clock.now());
      if (!updated.ok) return updated;
      await tx.agents.save(updated.value);
      return ok(updated.value);
    });
  }
}
