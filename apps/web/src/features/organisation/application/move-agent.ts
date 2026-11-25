import type { Id } from "@open-space/shared/domain";
import { agentActivity } from "../domain/activity";
import { moveAgent, type Agent } from "../domain/agent";
import { notFound, unknownReference, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import { ensureAgentIdle, ensureSeatAvailable } from "../domain/staffing";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";
import { recordActivity } from "./record-activity";

/** Cas d'usage : déplacer un agent vers un bureau (ou aucun). Verrous : bureau cible, puis agent. */
export class MoveAgent {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(agentId: Id, officeId: Id | null): Promise<Result<Agent, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const office = officeId === null ? null : await tx.offices.getForUpdate(officeId);
      if (officeId !== null && !office) return unknownReference("officeId", "Bureau introuvable.");
      const agent = await tx.agents.getForUpdate(agentId);
      if (!agent) return notFound("Agent introuvable.");
      if (agent.officeId === officeId) return ok(agent);
      const idle = ensureAgentIdle(await tx.tasks.countOpenByAgent(agentId));
      if (!idle.ok) return idle;
      if (office) {
        const seat = ensureSeatAvailable(office, await tx.agents.countByOffice(office.id));
        if (!seat.ok) return seat;
      }
      const now = this.clock.now();
      const moved = moveAgent(agent, officeId, now);
      await tx.agents.save(moved);
      await recordActivity(tx, this.ids, agentActivity("agent.moved", moved, now));
      return ok(moved);
    });
  }
}
