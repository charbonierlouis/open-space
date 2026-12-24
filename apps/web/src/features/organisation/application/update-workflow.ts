import type { Id } from "@open-space/shared/domain";
import { notFound, type OrganisationError } from "../domain/errors";
import { findDefaultWorkflow } from "../domain/default-workflows";
import { ok, type Result } from "../domain/result";
import {
  reviseWorkflow,
  workflowAgentChecker,
  workflowGroupChecker,
  type Workflow,
  type WorkflowDraft,
} from "../domain/workflow";
import type { Clock, OrganisationUnitOfWork } from "./ports";

/** Cas d'usage : modifier un workflow personnel (un workflow par défaut se duplique, il ne se modifie pas). */
export class UpdateWorkflow {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly clock: Clock,
  ) {}

  execute(
    workflowId: Id,
    changes: Partial<WorkflowDraft>,
  ): Promise<Result<Workflow, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const workflow =
        findDefaultWorkflow(workflowId) ?? (await tx.workflows.getForUpdate(workflowId));
      if (!workflow) return notFound("Workflow introuvable.");
      const isAgent = workflowAgentChecker(await tx.agents.list());
      const isGroup = workflowGroupChecker(await tx.agentGroups.list());
      const revised = reviseWorkflow(workflow, changes, this.clock.now(), isAgent, isGroup);
      if (!revised.ok) return revised;
      await tx.workflows.save(revised.value);
      return ok(revised.value);
    });
  }
}
