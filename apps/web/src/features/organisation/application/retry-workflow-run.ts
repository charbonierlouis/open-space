import type { Id } from "@open-space/shared/domain";
import { taskActivity } from "../domain/activity";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import { retryRun, stepHolder, type WorkflowRun } from "../domain/workflow-run";
import { advanceWorkflowTask } from "../domain/workflow-task";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";
import { recordActivity } from "./record-activity";

/**
 * Cas d'usage : « Relancer l'étape » d'un workflow en pause (#73). La même étape repart sous une
 * nouvelle tentative, confiée à l'agent de son rôle (qui doit toujours exister : sinon l'exécution
 * reste en pause et l'erreur le dit). Une étape de groupe est rendue à tout le groupe (#417).
 */
export class RetryWorkflowRun {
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
      const retried = retryRun(run, now);
      if (!retried.ok) return retried;
      const holder = stepHolder(
        run,
        { agents: await tx.agents.list(), groups: await tx.agentGroups.list() },
        { fresh: true },
      );
      if (!holder.ok) return holder;
      const moved = advanceWorkflowTask(task, holder.value, now);
      await tx.tasks.save(moved);
      await tx.workflowRuns.save(retried.value);
      await recordActivity(tx, this.ids, taskActivity("workflow.resumed", moved, now));
      return ok(retried.value);
    });
  }
}
