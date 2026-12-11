import type { Id } from "@open-space/shared/domain";
import { restrictAgent, type Agent } from "../domain/agent";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { Clock, OrganisationUnitOfWork } from "./ports";

/**
 * Cas d'usage : restreindre un agent d'avant #69 à des capacités choisies (#185). L'agent est lu
 * sous verrou : deux restrictions concurrentes ne passent pas toutes les deux. La restriction
 * s'applique tout de suite : le site refuse d'office les demandes d'outil qui en sortent.
 */
export class RestrictAgent {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly clock: Clock,
  ) {}

  execute(agentId: Id, capabilities: readonly string[]): Promise<Result<Agent, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const agent = await tx.agents.getForUpdate(agentId);
      if (!agent) return notFound("Agent introuvable.");
      const restricted = restrictAgent(agent, capabilities, this.clock.now());
      if (!restricted.ok) return restricted;
      await tx.agents.save(restricted.value);
      return ok(restricted.value);
    });
  }
}
