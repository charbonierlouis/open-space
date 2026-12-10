import type { Id } from "@open-space/shared/domain";
import { notFound, unknownReference, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { Task } from "../domain/task";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";
import { startRoutineRun } from "./routine-run";

/**
 * Cas d'usage : « Lancer une fois pour essayer ». Crée tout de suite la tâche de la routine (marquée
 * manuelle), comme une exécution planifiée, sans toucher à la prochaine échéance ni attendre la fin de
 * l'exécution précédente : c'est un geste explicite de l'utilisateur, même pour une routine en pause.
 * L'échéance de l'essai est l'instant du lancement (décalée d'une ms si elle est déjà prise).
 */
export class RunRoutineNow {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(id: Id): Promise<Result<Task, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const routine = await tx.routines.getForUpdate(id);
      if (!routine) return notFound("Routine introuvable.");
      const now = this.clock.now();
      const [latest] = await tx.tasks.listByRoutine(id, 1);
      const dueAt = Math.max(now, (latest?.routine?.dueAt ?? 0) + 1);
      const started = await startRoutineRun(
        tx,
        this.ids,
        routine,
        { routineId: id, dueAt, manual: true },
        now,
      );
      if (!started.ok) return started;
      if (started.value.kind === "unavailable") {
        return unknownReference("assignee", started.value.message);
      }
      return ok(started.value.task);
    });
  }
}
