import type { Id } from "@open-space/shared/domain";
import type { Agent } from "../domain/agent";
import { taskActivity } from "../domain/activity";
import { findDefaultWorkflow } from "../domain/default-workflows";
import { conflict, notFound, unknownReference, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import {
  agentOfStep,
  currentStep,
  startWorkflowRun,
  type WorkflowRun,
} from "../domain/workflow-run";
import { beginWorkflowTask } from "../domain/workflow-task";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";
import { recordActivity } from "./record-activity";

/**
 * Cas d'usage : confie une tâche à un workflow (#73). `assignments` associe chaque rôle du workflow
 * à un agent de l'entreprise. La tâche (backlog ou à faire) passe « En cours » chez l'agent de la
 * première étape ; l'étape attend la répartition, qui la réserve et l'envoie au bridge. La tâche
 * est verrouillée : deux lancements simultanés se sérialisent, le second est refusé (une seule
 * exécution active par tâche ; l'index unique partiel est le filet).
 */
export class StartWorkflowRun {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(
    taskId: Id,
    input: { workflowId: string; assignments: Readonly<Record<string, Id>> },
  ): Promise<Result<WorkflowRun, OrganisationError>> {
    return this.uow.run(async (tx) => {
      if (!(await tx.tasks.get(taskId))) return notFound("Tâche introuvable.");
      const task = await tx.tasks.getForUpdate(taskId);
      if (!task) return notFound("Tâche introuvable.");
      const workflow =
        findDefaultWorkflow(input.workflowId) ?? (await tx.workflows.get(input.workflowId));
      if (!workflow) return unknownReference("workflowId", "Workflow introuvable.");
      if (await tx.workflowRuns.getActiveByTask(taskId)) {
        return conflict("workflow_run_active", "Cette tâche a déjà un workflow en cours.");
      }
      const now = this.clock.now();
      const run = startWorkflowRun(
        { id: this.ids.newId(), now },
        {
          taskId,
          workflow,
          assignments: input.assignments,
          agents: await tx.agents.list(),
        },
      );
      if (!run.ok) return run;
      // `startWorkflowRun` a vérifié que l'agent de la première étape existe.
      const first = (await tx.agents.get(agentOfStep(run.value, currentStep(run.value)))) as Agent;
      const begun = beginWorkflowTask(task, first, now);
      if (!begun.ok) return begun;
      await tx.tasks.save(begun.value);
      await tx.workflowRuns.save(run.value);
      await recordActivity(
        tx,
        this.ids,
        taskActivity("workflow.started", begun.value, now, workflow.name),
      );
      return ok(run.value);
    });
  }
}
