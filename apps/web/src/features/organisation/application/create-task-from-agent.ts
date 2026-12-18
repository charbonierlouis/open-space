import type { AgentActionOutcome, AgentCreatedTaskStatus, Id } from "@open-space/shared/domain";
import {
  agentCreatedTaskActivity,
  agentStartedWorkflowActivity,
  taskActivity,
} from "../domain/activity";
import {
  createAgentTask,
  type AgentTaskRefusal,
  type AgentTaskRequest,
} from "../domain/agent-task-creation";
import {
  checkWorkflowLaunchable,
  checkWorkflowStartBudget,
  firstStepAgentId,
  refusalOfStartError,
} from "../domain/agent-workflow-actions";
import { findDefaultWorkflow } from "../domain/default-workflows";
import { err, type Result } from "../domain/result";
import type { Task } from "../domain/task";
import type { WorkflowRun } from "../domain/workflow-run";
import type { Clock, IdGenerator, OrganisationTransaction, OrganisationUnitOfWork } from "./ports";
import { recordActivity } from "./record-activity";
import { StartWorkflowRun, type StartPlan } from "./start-workflow-run";

/** Issue « tâche créée » d'une demande : de même forme pour la première demande et pour ses rejeux. */
const done = (task: Pick<Task, "id" | "status" | "officeId">): AgentActionOutcome => ({
  status: "done",
  result: {
    kind: "create_task",
    taskId: task.id,
    taskStatus: task.status as AgentCreatedTaskStatus,
    officeId: task.officeId,
  },
});

/**
 * Issue « tâche créée et lancée dans un workflow » (#213) : « En cours » chez l'agent de la première
 * étape, avec l'exécution lancée.
 */
const launched = (task: Pick<Task, "id" | "officeId">, run: WorkflowRun): AgentActionOutcome => ({
  status: "done",
  result: {
    kind: "create_task",
    taskId: task.id,
    taskStatus: "in_progress",
    officeId: task.officeId,
    workflowRun: { runId: run.id, workflowId: run.workflowId, agentId: firstStepAgentId(run) },
  },
});

/**
 * Cas d'usage : crée la tâche qu'un agent demande pendant sa tâche en cours (#212, `create_task`).
 * Le serveur fait foi : il revérifie tâche source, tentative, agent, profondeur, budget et cible
 * (`createAgentTask`). Idempotent par `requestId` : chaque onglet connecté relaie la demande, une
 * seule tâche est créée et tous reçoivent la même issue. Le verrou de la tâche source sérialise les
 * demandes concurrentes (budget et idempotence se lisent sur plusieurs lignes), l'unicité du
 * `requestId` en base en est le filet. Les refus sont des issues, jamais des exceptions.
 */
export class CreateTaskFromAgent {
  private readonly starter: StartWorkflowRun;

  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {
    this.starter = new StartWorkflowRun(uow, ids, clock);
  }

  execute(request: AgentTaskRequest): Promise<AgentActionOutcome> {
    return this.uow.run(async (tx): Promise<AgentActionOutcome> => {
      // Ordre des verrous de tous les cas d'usage : bureau, agent, puis tâche (jamais l'inverse : un
      // renvoi ou une modification de la source s'y bloquerait). La source est donc lue sans verrou,
      // verrouillée en dernier, puis tout ce qui en dépend est relu sous ce verrou.
      const known = await tx.tasks.get(request.taskId);
      const offices = await tx.offices.list();
      // L'agent à verrouiller : celui qu'on confie, ou celui de la première étape du workflow.
      const wanted = request.action.agentId ?? (await this.firstStepAgent(tx, request));
      const peeked = wanted === undefined ? null : await tx.agents.get(wanted);
      if (known) await tx.offices.getForUpdate(known.officeId);
      const targetOfficeId = peeked?.officeId ?? request.action.officeId ?? known?.officeId;
      if (targetOfficeId !== undefined && targetOfficeId !== known?.officeId) {
        await tx.offices.getForUpdate(targetOfficeId);
      }
      const agent = wanted === undefined ? null : await tx.agents.getForUpdate(wanted);
      // Relu après son verrou : l'agent a pu changer de bureau pendant l'attente.
      if (
        agent?.officeId &&
        agent.officeId !== targetOfficeId &&
        agent.officeId !== known?.officeId
      ) {
        await tx.offices.getForUpdate(agent.officeId);
      }
      const source = known ? await tx.tasks.getForUpdate(request.taskId) : null;

      const existing = await tx.tasks.findByAgentRequest(request.requestId);
      if (existing) {
        const run = await tx.workflowRuns.findByAgentRequest(request.requestId);
        const launchedHere = run !== null && run.taskId === existing.id;
        const sameRequest =
          existing.createdByAgent?.sourceTaskId === request.taskId &&
          existing.createdByAgent.agentId === request.agentId &&
          launchedHere === (request.action.workflowId !== undefined);
        if (!sameRequest) {
          return {
            status: "refused",
            code: "invalid_action",
            message: "Cette demande a déjà servi à une autre action.",
          };
        }
        return run && launchedHere ? launched(existing, run) : done(existing);
      }

      const now = this.clock.now();
      const created = createAgentTask({ id: this.ids.newId(), now }, request, {
        source,
        createdCount: await tx.tasks.countCreatedFromSource(request.taskId),
        agent,
        offices,
      });
      if (!created.ok) return { status: "refused", ...created.error };

      const task = created.value;
      // Avec un workflow, le lancement est décidé AVANT toute écriture : refusé, rien n'est créé.
      const { workflowId } = request.action;
      let launch: StartPlan | null = null;
      if (workflowId !== undefined) {
        const planned = await this.planLaunch(tx, request, task, workflowId);
        if (!planned.ok) return { status: "refused", ...planned.error };
        launch = planned.value;
      }

      await tx.tasks.save(task);
      const creator = await tx.agents.get(request.agentId);
      const creatorRef = { id: request.agentId, name: creator?.name ?? "Un agent" };
      await recordActivity(
        tx,
        this.ids,
        agentCreatedTaskActivity(task, creatorRef, { title: source?.title ?? "" }, now),
      );
      if (launch) {
        // `now + 1` : la création précède le lancement dans le journal.
        await this.starter.persist(
          tx,
          launch,
          agentStartedWorkflowActivity(launch.task, launch.workflow, creatorRef, now + 1),
        );
        return launched(launch.task, launch.run);
      }
      // `now + 1` : l'ordre du journal reste déterministe, la création précède l'affectation.
      if (agent) await recordActivity(tx, this.ids, taskActivity("task.assigned", task, now + 1));
      return done(task);
    });
  }

  /** Agent de la première étape du workflow demandé, à verrouiller avant la tâche (`undefined` : aucun). */
  private async firstStepAgent(
    tx: OrganisationTransaction,
    request: AgentTaskRequest,
  ): Promise<Id | undefined> {
    const { workflowId } = request.action;
    if (workflowId === undefined) return undefined;
    const workflow = findDefaultWorkflow(workflowId) ?? (await tx.workflows.get(workflowId));
    return workflow?.steps.find((step) => step.id === workflow.startStepId)?.agentId ?? undefined;
  }

  /**
   * Décide, sans rien écrire, du lancement dans le workflow de la tâche qui va être créée (#213) : budget
   * de lancements de la tâche source, workflow de l'entreprise lançable (`unknown_workflow`,
   * `workflow_not_launchable`), puis `StartWorkflowRun.plan`.
   */
  private async planLaunch(
    tx: OrganisationTransaction,
    request: AgentTaskRequest,
    task: Task,
    workflowId: Id,
  ): Promise<Result<StartPlan, AgentTaskRefusal>> {
    const workflow = findDefaultWorkflow(workflowId) ?? (await tx.workflows.get(workflowId));
    const unlaunchable =
      checkWorkflowStartBudget(await tx.workflowRuns.countStartedFromSource(request.taskId)) ??
      checkWorkflowLaunchable(workflow, await tx.agents.list());
    if (unlaunchable) return err(unlaunchable);
    const planned = await this.starter.plan(tx, task, workflowId, {
      agentId: request.agentId,
      sourceTaskId: request.taskId,
      requestId: request.requestId,
    });
    return planned.ok ? planned : err(refusalOfStartError(planned.error));
  }
}
