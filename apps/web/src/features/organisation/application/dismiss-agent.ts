import type { Id } from "@open-space/shared/domain";
import { agentActivity } from "../domain/activity";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import { ensureAgentMayBeDismissed } from "../domain/staffing";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";
import { recordActivity } from "./record-activity";
import { removeRoutines } from "./remove-routines";

/** Résultat d'un congé : les routines de l'agent ont été supprimées avec lui (à signaler). */
export interface Dismissal {
  readonly routinesDeleted: number;
}

/**
 * Cas d'usage : congédier un agent sans tâche à faire ni en cours. Ses tâches terminées survivent
 * avec `agentId` à `null` (garanti par `AgentRepository.delete`, dans la même transaction). Il
 * quitte aussi ses groupes (#413).
 *
 * Ses routines (celles qu'il devait exécuter) sont supprimées avec lui, par ce cas d'usage et non
 * par le dépôt : verrou de répartition d'abord (comme la matérialisation, sinon une exécution
 * créée en parallèle bloquerait la suppression et deux transactions pourraient s'attendre),
 * puis l'agent, puis chaque routine, dont les tâches survivent détachées.
 */
export class DismissAgent {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(agentId: Id): Promise<Result<Dismissal, OrganisationError>> {
    return this.uow.run(async (tx) => {
      await tx.tasks.lockDispatch();
      const agent = await tx.agents.getForUpdate(agentId);
      if (!agent) return notFound("Agent introuvable.");
      const dismissable = ensureAgentMayBeDismissed(
        agent,
        await tx.tasks.countOpenByAgent(agentId),
      );
      if (!dismissable.ok) return dismissable;
      const owned = await tx.routines.listByAssignedAgent(agentId);
      const routinesDeleted = await removeRoutines(
        tx,
        owned.map((routine) => routine.id),
      );
      await tx.agents.delete(agentId);
      await recordActivity(tx, this.ids, agentActivity("agent.dismissed", agent, this.clock.now()));
      return ok({ routinesDeleted });
    });
  }
}
