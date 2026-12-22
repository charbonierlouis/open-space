import type { Id } from "@open-space/shared/domain";
import { invalid, notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { RoutineSkipReason } from "../domain/routine";
import type { Task } from "../domain/task";
import { workflowProgress, type WorkflowProgress } from "../domain/workflow-run";
import type { OrganisationUnitOfWork } from "./ports";

/** Une ligne de l'historique : une exécution (tâche liée) ou une échéance sautée. */
export type RoutineHistoryEntry =
  | {
      readonly kind: "task";
      readonly dueAt: number;
      readonly task: Task;
      /** Avancement du workflow (#234) ; absent si la routine n'est pas confiée à un workflow. */
      readonly workflowProgress?: WorkflowProgress;
    }
  | {
      readonly kind: "skipped";
      readonly dueAt: number;
      readonly reason: RoutineSkipReason;
      readonly missedCount: number;
    };

/** Taille maximale d'une page d'historique. */
export const MAX_HISTORY_LIMIT = 100;

/** Requête : l'historique d'une routine, la plus récente échéance d'abord, au plus `limit` lignes. */
export class GetRoutineHistory {
  constructor(private readonly uow: OrganisationUnitOfWork) {}

  execute(id: Id, limit: number): Promise<Result<RoutineHistoryEntry[], OrganisationError>> {
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_HISTORY_LIMIT) {
      return Promise.resolve(
        invalid("limit", `La page doit contenir de 1 à ${MAX_HISTORY_LIMIT} lignes.`),
      );
    }
    return this.uow.run(async (tx) => {
      const routine = await tx.routines.get(id);
      if (!routine) return notFound("Routine introuvable.");
      const tasks = await tx.tasks.listByRoutine(id, limit);
      const runs =
        routine.assignee.kind === "workflow"
          ? await tx.workflowRuns.listLatestByTasks(tasks.map((task) => task.id))
          : [];
      const progress = new Map(runs.map((run) => [run.taskId, workflowProgress(run)]));
      const skips = await tx.routines.listSkips(id, limit);
      const entries: RoutineHistoryEntry[] = [
        ...tasks.map((task) => ({
          kind: "task" as const,
          dueAt: task.routine?.dueAt ?? task.createdAt,
          task,
          ...(progress.has(task.id) ? { workflowProgress: progress.get(task.id) } : {}),
        })),
        ...skips.map((skip) => ({ kind: "skipped" as const, ...skip })),
      ];
      return ok(entries.sort((a, b) => b.dueAt - a.dueAt).slice(0, limit));
    });
  }
}
