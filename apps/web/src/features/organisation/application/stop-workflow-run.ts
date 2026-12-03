import type { Id } from "@open-space/shared/domain";
import { taskActivity } from "../domain/activity";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import { STOPPED_BY_USER_MESSAGE, stopRun, type WorkflowRun } from "../domain/workflow-run";
import { finishWorkflowTask } from "../domain/workflow-task";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";
import { recordActivity } from "./record-activity";

/**
 * Cas d'usage : « Arrêter le workflow » (#73). Choix : la tâche passe « À valider » (pas « À faire »)
 * avec le dernier travail réalisé comme résultat : l'utilisateur peut le valider quand même, ou le
 * faire reprendre. Rien n'est perdu ni relancé en silence.
 */
export class StopWorkflowRun {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(taskId: Id): Promise<Result<WorkflowRun, OrganisationError>> {
    return this.uow.run(async (tx) => {
      if (!(await tx.tasks.get(taskId))) return notFound("Tâche introuvable.");
      const task = await tx.tasks.getForUpdate(taskId);
      if (!task) return notFound("Tâche introuvable.");
      const run = await tx.workflowRuns.getActiveByTask(taskId);
      if (!run) return notFound("Cette tâche n'a pas de workflow en cours.");
      const now = this.clock.now();
      const stopped = stopRun(run, now);
      if (!stopped.ok) return stopped;
      const finished = finishWorkflowTask(
        task,
        {
          result: run.lastWork?.result ?? null,
          resultTruncated: run.lastWork?.truncated ?? false,
          feedback: STOPPED_BY_USER_MESSAGE,
          usage: task.usage,
        },
        now,
      );
      await tx.tasks.save(finished);
      await tx.workflowRuns.save(stopped.value);
      await recordActivity(
        tx,
        this.ids,
        taskActivity("workflow.stopped", finished, now, "par vous"),
      );
      return ok(stopped.value);
    });
  }
}
