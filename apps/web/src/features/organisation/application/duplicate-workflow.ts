import type { Id } from "@open-space/shared/domain";
import { findDefaultWorkflow } from "../domain/default-workflows";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import { checkWorkflowName, duplicateWorkflow, type Workflow } from "../domain/workflow";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";

/**
 * Cas d'usage : copier un workflow (par défaut ou personnel) en workflow personnel modifiable.
 * Sans nom, la copie s'appelle « <nom> (copie) ».
 */
export class DuplicateWorkflow {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(workflowId: Id, name?: string): Promise<Result<Workflow, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const source = findDefaultWorkflow(workflowId) ?? (await tx.workflows.get(workflowId));
      if (!source) return notFound("Workflow introuvable.");
      let chosen: string | undefined;
      if (name !== undefined) {
        const checked = checkWorkflowName(name);
        if (!checked.ok) return checked;
        chosen = checked.value;
      }
      const copy = duplicateWorkflow(
        source,
        { id: this.ids.newId(), now: this.clock.now() },
        chosen,
      );
      await tx.workflows.save(copy);
      return ok(copy);
    });
  }
}
