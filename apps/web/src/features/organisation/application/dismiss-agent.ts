import type { Id } from "@open-space/shared/domain";
import { agentActivity } from "../domain/activity";
import { ensureAgentNotCeo } from "../domain/ceo";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import { ensureAgentIdle } from "../domain/staffing";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";
import { recordActivity } from "./record-activity";

/**
 * Cas d'usage : congédier un agent sans tâche à faire ni en cours. Ses tâches terminées survivent
 * avec `agentId` à `null` (garanti par `AgentRepository.delete`, dans la même transaction).
 */
export class DismissAgent {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(agentId: Id): Promise<Result<void, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const agent = await tx.agents.getForUpdate(agentId);
      if (!agent) return notFound("Agent introuvable.");
      const dismissable = ensureAgentNotCeo(agent);
      if (!dismissable.ok) return dismissable;
      const idle = ensureAgentIdle(await tx.tasks.countOpenByAgent(agentId));
      if (!idle.ok) return idle;
      await tx.agents.delete(agentId);
      await recordActivity(tx, this.ids, agentActivity("agent.dismissed", agent, this.clock.now()));
      return ok(undefined);
    });
  }
}
