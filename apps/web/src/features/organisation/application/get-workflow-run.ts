import type { Id } from "@open-space/shared/domain";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { WorkflowRun } from "../domain/workflow-run";
import type { OrganisationUnitOfWork } from "./ports";

/** Requête : l'exécution de workflow active d'une tâche, à défaut la dernière (#73). */
export class GetWorkflowRun {
  constructor(private readonly uow: OrganisationUnitOfWork) {}

  execute(taskId: Id): Promise<Result<WorkflowRun, OrganisationError>> {
    return this.uow.run(async (tx) => {
      if (!(await tx.tasks.get(taskId))) return notFound("Tâche introuvable.");
      const run =
        (await tx.workflowRuns.getActiveByTask(taskId)) ??
        (await tx.workflowRuns.latestByTask(taskId));
      return run ? ok(run) : notFound("Cette tâche n'a pas été confiée à un workflow.");
    });
  }
}
