import type { Id } from "@open-space/shared/domain";
import { findDefaultWorkflow } from "../domain/default-workflows";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import { ensureWorkflowDeletable } from "../domain/workflow";
import type { OrganisationUnitOfWork } from "./ports";

/** Cas d'usage : supprimer un workflow personnel (jamais un workflow par défaut). */
export class DeleteWorkflow {
  constructor(private readonly uow: OrganisationUnitOfWork) {}

  execute(workflowId: Id): Promise<Result<void, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const workflow =
        findDefaultWorkflow(workflowId) ?? (await tx.workflows.getForUpdate(workflowId));
      if (!workflow) return notFound("Workflow introuvable.");
      const deletable = ensureWorkflowDeletable(workflow);
      if (!deletable.ok) return deletable;
      await tx.workflows.delete(workflowId);
      return ok(undefined);
    });
  }
}
