import type { Id } from "@open-space/shared/domain";
import {
  setAgentConnectorLevels,
  setAgentPermissions,
  setAgentSkillLevels,
  type Agent,
} from "../domain/agent";
import { invalid, notFound, unknownReference, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { Clock, OrganisationTransaction, OrganisationUnitOfWork } from "./ports";

/**
 * Premier identifiant qui ne désigne pas un connecteur de l'entreprise (#207), avec la raison :
 * `unknown` (aucun outil de cet identifiant) ou `not_connector` (plugin, navigateur : pas de niveau).
 */
export async function findNonConnector(
  tx: Pick<OrganisationTransaction, "tools">,
  ids: readonly string[],
): Promise<{ readonly id: string; readonly reason: "unknown" | "not_connector" } | null> {
  for (const id of ids) {
    const tool = await tx.tools.get(id);
    if (!tool) return { id, reason: "unknown" };
    if (tool.kind !== "connector") return { id, reason: "not_connector" };
  }
  return null;
}

/**
 * Cas d'usage : régler les droits d'un agent, en une seule écriture : un niveau par capacité (agent
 * restreint), un niveau par connecteur (#207) et/ou un niveau par skill (#209), tout agent sauf le CEO. L'agent est lu sous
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
    connectorLevels?: Readonly<Record<string, unknown>>,
    skillLevels?: Readonly<Record<string, unknown>>,
  ): Promise<Result<Agent, OrganisationError>> {
    return this.uow.run(async (tx) => {
      if (levels === undefined && connectorLevels === undefined && skillLevels === undefined) {
        return invalid("levels", "Précisez des niveaux de capacités, de connecteurs ou de skills.");
      }
      const agent = await tx.agents.getForUpdate(agentId);
      if (!agent) return notFound("Agent introuvable.");
      const now = this.clock.now();
      let updated: Result<Agent, OrganisationError> = ok(agent);
      if (levels !== undefined) updated = setAgentPermissions(agent, levels, now);
      if (updated.ok && connectorLevels !== undefined) {
        const bad = await findNonConnector(tx, Object.keys(connectorLevels));
        if (bad) {
          const field = `connectorLevels.${bad.id}`;
          return bad.reason === "unknown"
            ? unknownReference(field, "Connecteur inconnu.")
            : invalid(field, "Seul un connecteur a un niveau d'accès réglable.");
        }
        updated = setAgentConnectorLevels(updated.value, connectorLevels, now);
      }
      if (updated.ok && skillLevels !== undefined) {
        updated = setAgentSkillLevels(updated.value, skillLevels, now);
      }
      if (!updated.ok) return updated;
      await tx.agents.save(updated.value);
      return ok(updated.value);
    });
  }
}
