import type { Id } from "@open-space/shared/domain";
import { taskActivity, type ActivityKind } from "../domain/activity";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import { approveTask, resetTask, reworkTask, type Task } from "../domain/task";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";
import { recordActivity } from "./record-activity";

/** Actions de l'utilisateur sur le statut d'une tâche (`in_progress` n'est jamais posé à la main). */
export type TaskAction = "approve" | "rework" | "reset";

const ACTIONS = {
  approve: { transition: approveTask, kind: "task.approved" },
  rework: { transition: reworkTask, kind: "task.reworked" },
  reset: { transition: resetTask, kind: "task.reset" },
} satisfies Record<
  TaskAction,
  { transition: (task: Task, now: number) => Result<Task, OrganisationError>; kind: ActivityKind }
>;

/** Cas d'usage : valider, faire reprendre ou remettre à faire une tâche (machine à états). */
export class ChangeTaskStatus {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(taskId: Id, action: TaskAction): Promise<Result<Task, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const task = await tx.tasks.getForUpdate(taskId);
      if (!task) return notFound("Tâche introuvable.");
      const now = this.clock.now();
      const { transition, kind } = ACTIONS[action];
      const changed = transition(task, now);
      if (!changed.ok) return changed;
      await tx.tasks.save(changed.value);
      await recordActivity(tx, this.ids, taskActivity(kind, changed.value, now));
      return ok(changed.value);
    });
  }
}
