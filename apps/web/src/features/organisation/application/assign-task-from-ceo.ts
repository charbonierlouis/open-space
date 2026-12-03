import type { Id } from "@open-space/shared/domain";
import { taskActivity } from "../domain/activity";
import { delegateCeoTask, type CeoAssignment } from "../domain/ceo-decision";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { Task } from "../domain/task";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";
import { recordActivity } from "./record-activity";

/**
 * Cas d'usage : applique la décision du CEO (#88, acceptée par l'utilisateur ou directe) : la tâche
 * quitte le bureau du CEO pour celui de l'agent choisi et lui est attribuée (`delegateCeoTask`).
 * Idempotent : rejouer la même décision ne change rien et ne journalise pas deux fois.
 * Verrous dans l'ordre : bureau du CEO (celui de la tâche), bureau puis agent cibles (puis le bureau
 * courant de l'agent s'il a changé entre-temps), puis tâche.
 */
export class AssignTaskFromCeo {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(taskId: Id, decision: CeoAssignment): Promise<Result<Task, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const known = await tx.tasks.get(taskId);
      if (!known) return notFound("Tâche introuvable.");
      await tx.offices.getForUpdate(known.officeId);
      const target = await tx.agents.get(decision.agentId);
      if (target?.officeId) await tx.offices.getForUpdate(target.officeId);
      if (target) {
        // Relu après son verrou : l'agent a pu changer de bureau pendant l'attente ; on verrouille
        // alors le bureau où il est vraiment (celui où la tâche va arriver).
        const locked = await tx.agents.getForUpdate(target.id);
        if (locked?.officeId && locked.officeId !== target.officeId) {
          await tx.offices.getForUpdate(locked.officeId);
        }
      }
      const task = await tx.tasks.getForUpdate(taskId);
      if (!task) return notFound("Tâche introuvable.");
      const now = this.clock.now();
      const agents = await tx.agents.list();
      const delegated = delegateCeoTask(task, agents, decision, now);
      if (!delegated.ok) return delegated;
      // Décision déjà appliquée : rien à écrire.
      if (delegated.value === task) return ok(task);
      await tx.tasks.save(delegated.value);
      const agent = agents.find((candidate) => candidate.id === delegated.value.agentId);
      await recordActivity(
        tx,
        this.ids,
        taskActivity("task.delegated", delegated.value, now, agent?.name),
      );
      return ok(delegated.value);
    });
  }
}
