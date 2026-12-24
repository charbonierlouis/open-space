import type { Id } from "@open-space/shared/domain";
import { agentActivity } from "../domain/activity";
import { moveAgent, type Agent } from "../domain/agent";
import { notFound, unknownReference, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import { ensureAgentIdle, ensureSeatAvailable } from "../domain/staffing";
import { narrowToolAccess, resolveToolIds } from "../domain/tool-access";
import type { Clock, IdGenerator, OrganisationTransaction, OrganisationUnitOfWork } from "./ports";
import { recordActivity } from "./record-activity";

/**
 * Cas d'usage : déplacer un agent vers un bureau (ou aucun). Verrous :
 * répartition, puis bureau cible, puis agent.
 *
 * Groupes (#413) : l'agent quitte ceux de son ancien bureau. C'est pourquoi le verrou de répartition,
 * sous lequel les groupes sont lus et modifiés, passe en premier.
 *
 * Accès aux outils : la sélection explicite de l'agent est intersectée avec celle du nouveau bureau.
 *
 * Journal : une entrée `agent.moved` par bureau concerné, pour que le déplacement apparaisse dans
 * l'historique des deux : le départ (rattaché au bureau source, avec la destination en détail) à
 * `now`, puis l'arrivée (rattachée au bureau cible, avec la provenance) à `now + 1`. Un agent sans
 * bureau (source ou cible) n'a que l'entrée de l'autre côté.
 */
export class MoveAgent {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(agentId: Id, officeId: Id | null): Promise<Result<Agent, OrganisationError>> {
    return this.uow.run((tx) => this.executeIn(tx, agentId, officeId));
  }

  /** Dans la transaction d'un appelant (cas d'usage composé). */
  async executeIn(
    tx: OrganisationTransaction,
    agentId: Id,
    officeId: Id | null,
  ): Promise<Result<Agent, OrganisationError>> {
    await tx.tasks.lockDispatch();
    const office = officeId === null ? null : await tx.offices.getForUpdate(officeId);
    if (officeId !== null && !office) return unknownReference("officeId", "Bureau introuvable.");
    const agent = await tx.agents.getForUpdate(agentId);
    if (!agent) return notFound("Agent introuvable.");
    if (agent.officeId === officeId) return ok(agent);
    const now = this.clock.now();
    const moved = moveAgent(agent, office, now);
    if (!moved.ok) return moved;
    const idle = ensureAgentIdle(await tx.tasks.countOpenByAgent(agentId));
    if (!idle.ok) return idle;
    if (office) {
      const seat = ensureSeatAvailable(office, await tx.agents.countByOffice(office.id));
      if (!seat.ok) return seat;
    }
    const source = agent.officeId === null ? null : await tx.offices.get(agent.officeId);
    // Accès aux outils (#116) : une sélection explicite est intersectée avec ce que permet le nouveau
    // bureau (l'entreprise, sans bureau) : l'inclusion reste vraie, et le déplacement n'est jamais
    // refusé pour cette raison. Un agent en `inherit` suit son nouveau bureau.
    // Lecture des outils sans verrou : un retrait concurrent (`RemoveCompanyTool`, qui verrouille les
    // outils puis réécrit la ligne de cet agent, donc attend notre verrou d'agent) est sans effet ici.
    // Au pire nous gardons un identifiant en cours de retrait ; il disparaît de l'agent au commit du
    // retrait, qui relit la ligne sous verrou. Aucun accès ne survit vers un outil supprimé.
    const companyIds = (await tx.tools.list()).map((tool) => tool.id);
    const permitted = office ? resolveToolIds(office.toolAccess, companyIds) : companyIds;
    const toolAccess = narrowToolAccess(moved.value.toolAccess, permitted);
    await tx.agents.save({ ...moved.value, toolAccess });
    await tx.agentGroups.removeAgent(agentId);
    if (source) {
      const to = office ? `vers « ${office.name} »` : "vers aucun bureau";
      await recordActivity(tx, this.ids, agentActivity("agent.moved", agent, now, to));
    }
    if (office) {
      const from = source ? `depuis « ${source.name} »` : "depuis aucun bureau";
      const at = source ? now + 1 : now;
      await recordActivity(tx, this.ids, agentActivity("agent.moved", moved.value, at, from));
    }
    return ok({ ...moved.value, toolAccess });
  }
}
