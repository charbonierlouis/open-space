import type { AgentActionOutcome, AgentCreatedTaskStatus } from "@open-space/shared/domain";
import { agentCreatedTaskActivity, taskActivity } from "../domain/activity";
import { createAgentTask, type AgentTaskRequest } from "../domain/agent-task-creation";
import type { Task } from "../domain/task";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";
import { recordActivity } from "./record-activity";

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
 * Cas d'usage : crée la tâche qu'un agent demande pendant sa tâche en cours (#212, `create_task`).
 * Le serveur fait foi : il revérifie tâche source, tentative, agent, profondeur, budget et cible
 * (`createAgentTask`). Idempotent par `requestId` : chaque onglet connecté relaie la demande, une
 * seule tâche est créée et tous reçoivent la même issue. Le verrou de la tâche source sérialise les
 * demandes concurrentes (budget et idempotence se lisent sur plusieurs lignes), l'unicité du
 * `requestId` en base en est le filet. Les refus sont des issues, jamais des exceptions.
 */
export class CreateTaskFromAgent {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(request: AgentTaskRequest): Promise<AgentActionOutcome> {
    return this.uow.run(async (tx): Promise<AgentActionOutcome> => {
      const source = await tx.tasks.getForUpdate(request.taskId);
      const existing = await tx.tasks.findByAgentRequest(request.requestId);
      if (existing) {
        const sameRequest =
          existing.createdByAgent?.sourceTaskId === request.taskId &&
          existing.createdByAgent.agentId === request.agentId;
        return sameRequest
          ? done(existing)
          : {
              status: "refused",
              code: "invalid_action",
              message: "Cette demande a déjà servi à une autre action.",
            };
      }

      const offices = await tx.offices.list();
      const wanted = request.action.agentId;
      const peeked = wanted === undefined ? null : await tx.agents.get(wanted);
      // Ordre des verrous des autres cas d'usage de création : bureau, puis agent.
      const officeId = peeked?.officeId ?? request.action.officeId ?? source?.officeId;
      if (officeId !== undefined) await tx.offices.getForUpdate(officeId);
      const agent = wanted === undefined ? null : await tx.agents.getForUpdate(wanted);

      const now = this.clock.now();
      const created = createAgentTask({ id: this.ids.newId(), now }, request, {
        source,
        createdCount: await tx.tasks.countCreatedFromSource(request.taskId),
        agent,
        offices,
      });
      if (!created.ok) return { status: "refused", ...created.error };

      const task = created.value;
      await tx.tasks.save(task);
      const creator = await tx.agents.get(request.agentId);
      await recordActivity(
        tx,
        this.ids,
        agentCreatedTaskActivity(
          task,
          { id: request.agentId, name: creator?.name ?? "Un agent" },
          { title: source?.title ?? "" },
          now,
        ),
      );
      // `now + 1` : l'ordre du journal reste déterministe, la création précède l'affectation.
      if (agent) await recordActivity(tx, this.ids, taskActivity("task.assigned", task, now + 1));
      return done(task);
    });
  }
}
