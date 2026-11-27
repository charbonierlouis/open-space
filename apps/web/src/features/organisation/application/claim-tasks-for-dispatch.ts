import { selectDispatchable, toTaskAssignment, type TaskAssignment } from "../domain/dispatch";
import type { OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import { claimTask } from "../domain/task";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";

/**
 * Cas d'usage : réserve les tâches à envoyer au bridge (une tentative par tâche) et renvoie leurs
 * affectations. Le verrou de répartition est posé avant toute lecture : deux réservations
 * concurrentes s'exécutent l'une après l'autre, la seconde voit les réservations de la première.
 * Chaque tâche choisie est ensuite verrouillée et revalidée (modifiée ou supprimée entre-temps :
 * elle est sautée). Seule la réservation est écrite ; l'état de la tâche ne change qu'au
 * `task.started` relayé par le navigateur.
 */
export class ClaimTasksForDispatch {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(capacity: number): Promise<Result<TaskAssignment[], OrganisationError>> {
    return this.uow.run(async (tx) => {
      await tx.tasks.lockDispatch();
      const now = this.clock.now();
      const tasks = [
        ...(await tx.tasks.list({ status: "todo" })),
        ...(await tx.tasks.list({ status: "in_progress" })),
      ];
      const chosen = selectDispatchable(
        tasks,
        await tx.agents.list(),
        await tx.offices.list(),
        capacity,
        now,
      );
      const assignments: TaskAssignment[] = [];
      for (const candidate of chosen) {
        const task = await tx.tasks.getForUpdate(candidate.id);
        if (!task || task.agentId === null) continue;
        const agent = await tx.agents.get(task.agentId);
        const office = await tx.offices.get(task.officeId);
        if (!agent || !office) continue;
        // Revalide sur l'état verrouillé : seul cet état fait foi (la sélection date de la lecture).
        if (selectDispatchable([task], [agent], [office], 1, now).length === 0) continue;
        const attemptId = this.ids.newId();
        const claimed = claimTask(task, attemptId, now);
        if (!claimed.ok) continue;
        await tx.tasks.save(claimed.value);
        assignments.push(toTaskAssignment(claimed.value, agent, office, attemptId));
      }
      return ok(assignments);
    });
  }
}
