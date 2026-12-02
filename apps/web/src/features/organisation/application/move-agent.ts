import type { Id } from "@open-space/shared/domain";
import { agentActivity } from "../domain/activity";
import { ensureAgentNotCeo, ensureOfficeAcceptsHires } from "../domain/ceo";
import { moveAgent, type Agent } from "../domain/agent";
import { notFound, unknownReference, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import { ensureAgentIdle, ensureSeatAvailable } from "../domain/staffing";
import type { Clock, IdGenerator, OrganisationTransaction, OrganisationUnitOfWork } from "./ports";
import { recordActivity } from "./record-activity";

/**
 * Cas d'usage : déplacer un agent vers un bureau (ou aucun). Verrous : bureau cible, puis agent.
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
    const office = officeId === null ? null : await tx.offices.getForUpdate(officeId);
    if (officeId !== null && !office) return unknownReference("officeId", "Bureau introuvable.");
    const agent = await tx.agents.getForUpdate(agentId);
    if (!agent) return notFound("Agent introuvable.");
    if (agent.officeId === officeId) return ok(agent);
    const movable = ensureAgentNotCeo(agent);
    if (!movable.ok) return movable;
    if (office) {
      const open = ensureOfficeAcceptsHires(office);
      if (!open.ok) return open;
    }
    const idle = ensureAgentIdle(await tx.tasks.countOpenByAgent(agentId));
    if (!idle.ok) return idle;
    if (office) {
      const seat = ensureSeatAvailable(office, await tx.agents.countByOffice(office.id));
      if (!seat.ok) return seat;
    }
    const now = this.clock.now();
    const source = agent.officeId === null ? null : await tx.offices.get(agent.officeId);
    const moved = moveAgent(agent, officeId, now);
    await tx.agents.save(moved);
    if (source) {
      const to = office ? `vers « ${office.name} »` : "vers aucun bureau";
      await recordActivity(tx, this.ids, agentActivity("agent.moved", agent, now, to));
    }
    if (office) {
      const from = source ? `depuis « ${source.name} »` : "depuis aucun bureau";
      const at = source ? now + 1 : now;
      await recordActivity(tx, this.ids, agentActivity("agent.moved", moved, at, from));
    }
    return ok(moved);
  }
}
