import type { Id } from "@open-space/shared/domain";
import { setAgentPermissions, type Agent } from "../domain/agent";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { Clock, OrganisationUnitOfWork } from "./ports";

/**
 * Cas d'usage : régler les droits d'un agent restreint, un niveau par capacité. L'agent est lu sous
 * verrou. Une tâche déjà lancée garde ses droits (ils sont lus au lancement) ; les nouveaux
 * s'appliquent au prochain lancement.
 */
export class SetAgentPermissions {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly clock: Clock,
  ) {}

  execute(
    agentId: Id,
    levels: Readonly<Record<string, unknown>>,
  ): Promise<Result<Agent, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const agent = await tx.agents.getForUpdate(agentId);
      if (!agent) return notFound("Agent introuvable.");
      const updated = setAgentPermissions(agent, levels, this.clock.now());
      if (!updated.ok) return updated;
      await tx.agents.save(updated.value);
      return ok(updated.value);
    });
  }
}
