import type { Id } from "@open-space/shared/domain";
import { taskActivity, type ActivityDraft } from "../domain/activity";
import type { Agent } from "../domain/agent";
import { findDefaultWorkflow } from "../domain/default-workflows";
import { conflict, notFound, unknownReference, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { Task } from "../domain/task";
import type { Workflow } from "../domain/workflow";
import {
  agentOfStep,
  currentStep,
  startWorkflowRun,
  type WorkflowRun,
  type WorkflowRunStartedByAgent,
} from "../domain/workflow-run";
import { beginWorkflowTask } from "../domain/workflow-task";
import type { Clock, IdGenerator, OrganisationTransaction, OrganisationUnitOfWork } from "./ports";
import { recordActivity } from "./record-activity";

/** Ce que le lancement a décidé, sans rien avoir écrit : la tâche lancée et son exécution. */
export interface StartPlan {
  readonly task: Task;
  readonly run: WorkflowRun;
  readonly workflow: Pick<Workflow, "id" | "name">;
  /** Instant du lancement (celui de la tâche, de l'exécution et du journal). */
  readonly now: number;
}

/**
 * Cas d'usage : confie une tâche à un workflow de l'entreprise (#73). L'affectation se déduit des
 * étapes (chacune désigne son agent) ; un workflow par défaut ou une étape dont l'agent a été renvoyé,
 * est sans bureau ou à choisir est refusé. La tâche (backlog ou à faire) passe « En cours » chez l'agent de la
 * première étape ; l'étape attend la répartition, qui la réserve et l'envoie au bridge. La tâche
 * est verrouillée : deux lancements simultanés se sérialisent, le second est refusé (une seule
 * exécution active par tâche ; l'index unique partiel est le filet).
 *
 * Réutilisé par les agents (#213) dans leur propre unité de travail : `plan` décide sans écrire (la
 * création d'une tâche et son lancement sont alors tout ou rien), `persist` écrit.
 */
export class StartWorkflowRun {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(
    taskId: Id,
    input: { workflowId: string },
  ): Promise<Result<WorkflowRun, OrganisationError>> {
    return this.uow.run(async (tx) => {
      if (!(await tx.tasks.get(taskId))) return notFound("Tâche introuvable.");
      const task = await tx.tasks.getForUpdate(taskId);
      if (!task) return notFound("Tâche introuvable.");
      const planned = await this.plan(tx, task, input.workflowId);
      if (!planned.ok) return planned;
      await this.persist(tx, planned.value);
      return ok(planned.value.run);
    });
  }

  /**
   * Décide du lancement de `task` (déjà verrouillée, éventuellement pas encore enregistrée) sans rien
   * écrire. `startedByAgent` : trace de l'agent qui lance (#213). `task` reste libre de toute
   * exécution active.
   */
  async plan(
    tx: OrganisationTransaction,
    task: Task,
    workflowId: string,
    startedByAgent?: WorkflowRunStartedByAgent,
  ): Promise<Result<StartPlan, OrganisationError>> {
    const workflow = findDefaultWorkflow(workflowId) ?? (await tx.workflows.get(workflowId));
    if (!workflow) return unknownReference("workflowId", "Workflow introuvable.");
    if (await tx.workflowRuns.getActiveByTask(task.id)) {
      return conflict("workflow_run_active", "Cette tâche a déjà un workflow en cours.");
    }
    const now = this.clock.now();
    const run = startWorkflowRun(
      { id: this.ids.newId(), now },
      {
        taskId: task.id,
        workflow,
        agents: await tx.agents.list(),
        ...(startedByAgent && { startedByAgent }),
      },
    );
    if (!run.ok) return run;
    // `startWorkflowRun` a vérifié que l'agent de la première étape existe.
    const first = (await tx.agents.get(agentOfStep(run.value, currentStep(run.value)))) as Agent;
    const begun = beginWorkflowTask(task, first, now);
    if (!begun.ok) return begun;
    return ok({ task: begun.value, run: run.value, workflow, now });
  }

  /** Écrit un lancement décidé par `plan` : la tâche, l'exécution et le journal. */
  async persist(
    tx: OrganisationTransaction,
    { task, run, workflow, now }: StartPlan,
    activity?: ActivityDraft,
  ): Promise<void> {
    await tx.tasks.save(task);
    await tx.workflowRuns.save(run);
    await recordActivity(
      tx,
      this.ids,
      activity ?? taskActivity("workflow.started", task, now, workflow.name),
    );
  }
}
