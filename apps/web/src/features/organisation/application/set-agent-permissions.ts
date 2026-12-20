import type { Id } from "@open-space/shared/domain";
import { setAgentPermissions, setAgentSkillLevels, type Agent } from "../domain/agent";
import { invalid, notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { Clock, OrganisationUnitOfWork } from "./ports";

/**
 * Cas d'usage : régler les droits d'un agent, en une seule écriture : un niveau par capacité (agent
 * restreint), et/ou un niveau par skill (#209), tout agent sauf le CEO. Les connecteurs n'ont plus de niveaux (#290). L'agent est lu sous
 * verrou ; un refus n'écrit rien. Une tâche déjà lancée garde ses droits (ils sont lus au
 * lancement) ; les nouveaux s'appliquent au prochain lancement.
 */
export class SetAgentPermissions {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly clock: Clock,
  ) {}

  execute(
    agentId: Id,
    levels: Readonly<Record<string, unknown>> | undefined,
    skillLevels?: Readonly<Record<string, unknown>>,
  ): Promise<Result<Agent, OrganisationError>> {
    return this.uow.run(async (tx) => {
      if (levels === undefined && skillLevels === undefined) {
        return invalid("levels", "Précisez des niveaux de capacités ou de skills.");
      }
      const agent = await tx.agents.getForUpdate(agentId);
      if (!agent) return notFound("Agent introuvable.");
      const now = this.clock.now();
      let updated: Result<Agent, OrganisationError> = ok(agent);
      if (levels !== undefined) updated = setAgentPermissions(agent, levels, now);
      if (updated.ok && skillLevels !== undefined) {
        updated = setAgentSkillLevels(updated.value, skillLevels, now);
      }
      if (!updated.ok) return updated;
      await tx.agents.save(updated.value);
      return ok(updated.value);
    });
  }
}
