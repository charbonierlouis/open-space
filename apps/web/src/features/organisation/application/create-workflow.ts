import type { OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import {
  createWorkflow,
  workflowAgentChecker,
  workflowGroupChecker,
  type Workflow,
  type WorkflowDraft,
} from "../domain/workflow";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";

/** Cas d'usage : créer un workflow personnel (chaque étape désigne un agent de l'entreprise). */
export class CreateWorkflow {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(draft: WorkflowDraft): Promise<Result<Workflow, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const isAgent = workflowAgentChecker(await tx.agents.list());
      const isGroup = workflowGroupChecker(await tx.agentGroups.list());
      const created = createWorkflow(
        { id: this.ids.newId(), now: this.clock.now() },
        draft,
        isAgent,
        isGroup,
      );
      if (!created.ok) return created;
      await tx.workflows.save(created.value);
      return ok(created.value);
    });
  }
}
