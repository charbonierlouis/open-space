import type { Id } from "@open-space/shared/domain";
import { findDefaultWorkflow } from "../domain/default-workflows";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { Workflow } from "../domain/workflow";
import type { OrganisationUnitOfWork } from "./ports";

/** Requête : un workflow par identifiant (par défaut ou de l'entreprise). */
export class GetWorkflow {
  constructor(private readonly uow: OrganisationUnitOfWork) {}

  execute(workflowId: Id): Promise<Result<Workflow, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const workflow = findDefaultWorkflow(workflowId) ?? (await tx.workflows.get(workflowId));
      return workflow ? ok(workflow) : notFound("Workflow introuvable.");
    });
  }
}
