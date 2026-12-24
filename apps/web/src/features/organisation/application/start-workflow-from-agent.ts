import type { AgentActionOutcome } from "@open-space/shared/domain";
import { agentStartedWorkflowActivity } from "../domain/activity";
import {
  checkAgentWorkflowStart,
  firstStepAgentId,
  refusalOfStartError,
  type AgentWorkflowStartRequest,
} from "../domain/agent-workflow-actions";
import { findDefaultWorkflow } from "../domain/default-workflows";
import type { WorkflowRun } from "../domain/workflow-run";
import { lockOfficesThenAgents } from "./agent-action-locks";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";
import { StartWorkflowRun } from "./start-workflow-run";

/** Issue « workflow lancé » d'une demande : de même forme pour la première demande et pour ses rejeux. */
const done = (run: WorkflowRun, firstAgentId: string): AgentActionOutcome => ({
  status: "done",
  result: {
    kind: "start_workflow",
    taskId: run.taskId,
    workflowId: run.workflowId,
    runId: run.id,
    agentId: firstAgentId,
  },
});

/**
 * Cas d'usage : lance un workflow de l'entreprise sur une tâche qu'un agent a créée depuis sa tâche en
 * cours (#213, `start_workflow`). Le serveur fait foi : source, tentative, agent, profondeur, budget de
 * lancements, « tâche lançable par l'agent » (même tâche source, Backlog ou À faire, sans workflow en
 * cours), workflow de l'entreprise à jour, puis `StartWorkflowRun` (réutilisé dans la même unité de
 * travail). Idempotent par `requestId` : plusieurs onglets ne lancent qu'une exécution. Ordre des
 * verrous commun aux cas d'usage : bureaux, agent de la première étape, tâche source, puis tâche
 * cible. Les refus sont des issues, jamais des exceptions.
 */
export class StartWorkflowFromAgent {
  private readonly starter: StartWorkflowRun;

  constructor(
    private readonly uow: OrganisationUnitOfWork,
    ids: IdGenerator,
    clock: Clock,
  ) {
    this.starter = new StartWorkflowRun(uow, ids, clock);
  }

  execute(request: AgentWorkflowStartRequest): Promise<AgentActionOutcome> {
    return this.uow.run(async (tx): Promise<AgentActionOutcome> => {
      const { workflowId, taskId: targetId } = request.action;
      const known = await tx.tasks.get(request.taskId);
      const peekedTarget = await tx.tasks.get(targetId);
      const peekedWorkflow =
        findDefaultWorkflow(workflowId) ?? (await tx.workflows.get(workflowId));
      const firstStep = peekedWorkflow?.steps.find(
        (step) => step.id === peekedWorkflow.startStepId,
      );
      await lockOfficesThenAgents(tx, {
        officeIds: [known?.officeId, peekedTarget?.officeId].flatMap((id) => (id ? [id] : [])),
        agentIds: firstStep?.agentId ? [firstStep.agentId] : [],
      });
      const source = known ? await tx.tasks.getForUpdate(request.taskId) : null;
      const target =
        peekedTarget && targetId !== request.taskId
          ? await tx.tasks.getForUpdate(targetId)
          : peekedTarget;

      const existing = await tx.workflowRuns.findByAgentRequest(request.requestId);
      if (existing) {
        const sameRequest =
          existing.startedByAgent?.sourceTaskId === request.taskId &&
          existing.startedByAgent.agentId === request.agentId &&
          existing.taskId === targetId &&
          existing.workflowId === workflowId;
        return sameRequest
          ? done(existing, firstStepAgentId(existing, await tx.agentGroups.list()))
          : {
              status: "refused",
              code: "invalid_action",
              message: "Cette demande a déjà servi à une autre action.",
            };
      }

      const workflow = findDefaultWorkflow(workflowId) ?? (await tx.workflows.get(workflowId));
      const agents = await tx.agents.list();
      const groups = await tx.agentGroups.list();
      const refused = checkAgentWorkflowStart(request, {
        source,
        startedCount: await tx.workflowRuns.countStartedFromSource(request.taskId),
        target,
        targetRunActive: target
          ? (await tx.workflowRuns.getActiveByTask(target.id)) !== null
          : false,
        workflow,
        agents,
        groups,
      });
      if (refused) return { status: "refused", ...refused };

      // `checkAgentWorkflowStart` a vérifié la source, la cible et le workflow.
      const planned = await this.starter.plan(
        tx,
        target as NonNullable<typeof target>,
        workflowId,
        {
          agentId: request.agentId,
          sourceTaskId: request.taskId,
          requestId: request.requestId,
        },
      );
      if (!planned.ok) return { status: "refused", ...refusalOfStartError(planned.error) };

      const launcher = agents.find((agent) => agent.id === request.agentId);
      await this.starter.persist(
        tx,
        planned.value,
        agentStartedWorkflowActivity(
          planned.value.task,
          planned.value.workflow,
          { id: request.agentId, name: launcher?.name ?? "Un agent" },
          planned.value.now,
        ),
      );
      return done(planned.value.run, firstStepAgentId(planned.value.run, groups));
    });
  }
}
