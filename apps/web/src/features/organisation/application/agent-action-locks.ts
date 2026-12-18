import type { Id } from "@open-space/shared/domain";
import type { OrganisationTransaction } from "./ports";

/**
 * Verrous des actions d'un agent (#212, #213) dans l'ordre commun à tous les cas d'usage : les
 * bureaux, puis les agents, puis (l'appelant) les tâches, jamais l'inverse : un renvoi ou un
 * déplacement concurrent s'y bloquerait. Plusieurs bureaux et plusieurs agents se verrouillent dans
 * l'ordre croissant de leur identifiant : deux actions concurrentes ne s'attendent jamais l'une l'autre en croix.
 *
 * Les agents sont d'abord lus sans verrou pour connaître leur bureau, puis verrouillés ; un agent qui
 * a changé de bureau pendant l'attente fait verrouiller aussi son nouveau bureau.
 */
export async function lockOfficesThenAgents(
  tx: OrganisationTransaction,
  { officeIds, agentIds }: { officeIds: readonly Id[]; agentIds: readonly Id[] },
): Promise<void> {
  const wantedAgents = [...new Set(agentIds)].sort();
  const offices = new Set(officeIds);
  for (const agentId of wantedAgents) {
    const peeked = await tx.agents.get(agentId);
    if (peeked?.officeId) offices.add(peeked.officeId);
  }
  const locked = new Set<Id>();
  for (const officeId of [...offices].sort()) {
    await tx.offices.getForUpdate(officeId);
    locked.add(officeId);
  }
  for (const agentId of wantedAgents) {
    const agent = await tx.agents.getForUpdate(agentId);
    if (agent?.officeId && !locked.has(agent.officeId)) {
      await tx.offices.getForUpdate(agent.officeId);
      locked.add(agent.officeId);
    }
  }
}
