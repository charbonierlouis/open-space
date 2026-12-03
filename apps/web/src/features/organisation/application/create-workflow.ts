import type { OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import { createWorkflow, type Workflow, type WorkflowDraft } from "../domain/workflow";
import { workflowRoleChecker } from "../domain/workflow-role";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";

/** Cas d'usage : créer un workflow personnel (les rôles peuvent être les profils de l'entreprise). */
export class CreateWorkflow {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(draft: WorkflowDraft): Promise<Result<Workflow, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const isRole = workflowRoleChecker(await tx.customProfiles.list());
      const created = createWorkflow(
        { id: this.ids.newId(), now: this.clock.now() },
        draft,
        isRole,
      );
      if (!created.ok) return created;
      await tx.workflows.save(created.value);
      return ok(created.value);
    });
  }
}
