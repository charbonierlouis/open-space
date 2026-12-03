import type { Id } from "@open-space/shared/domain";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import { isCurrentRun, type WorkflowRun } from "../domain/workflow-run";
import type { OrganisationUnitOfWork } from "./ports";

/**
 * Requête : l'exécution de workflow active d'une tâche, à défaut la dernière (#73), et si elle explique
 * encore la tâche (`current`, #75 : une ancienne exécution ne doit pas être prise pour celle du résultat
 * actuel).
 */
export class GetWorkflowRun {
  constructor(private readonly uow: OrganisationUnitOfWork) {}

  execute(taskId: Id): Promise<Result<{ run: WorkflowRun; current: boolean }, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const task = await tx.tasks.get(taskId);
      if (!task) return notFound("Tâche introuvable.");
      const run =
        (await tx.workflowRuns.getActiveByTask(taskId)) ??
        (await tx.workflowRuns.latestByTask(taskId));
      return run
        ? ok({ run, current: isCurrentRun(run, task) })
        : notFound("Cette tâche n'a pas été confiée à un workflow.");
    });
  }
}
