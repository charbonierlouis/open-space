import type { AgentActionOutcome, Id } from "@open-space/shared/domain";
import { agentCreatedWorkflowActivity } from "../domain/activity";
import {
  createAgentWorkflow,
  type AgentWorkflowCreationRequest,
} from "../domain/agent-workflow-actions";
import { lockOfficesThenAgents } from "./agent-action-locks";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";
import { recordActivity } from "./record-activity";

/** Issue « workflow créé » d'une demande : de même forme pour la première demande et pour ses rejeux. */
const done = (workflowId: Id): AgentActionOutcome => ({
  status: "done",
  result: { kind: "create_workflow", workflowId },
});

/**
 * Cas d'usage : crée le workflow de l'entreprise qu'un agent demande pendant sa tâche en cours (#213,
 * `create_workflow`). Le serveur fait foi : il revérifie tâche source, tentative, agent, profondeur,
 * budget, puis le brouillon avec les règles du domaine des workflows (`checkWorkflowDraft`, agents
 * des étapes embauchés dans l'entreprise, CEO exclu), dont le premier refus est rendu au modèle.
 * Idempotent par `requestId` : chaque onglet connecté relaie la demande, un seul workflow est créé et
 * tous reçoivent la même issue. Ordre des verrous commun aux cas d'usage : bureaux, agents des
 * étapes, puis tâche source (budget et idempotence se lisent sur plusieurs lignes ; l'unicité du
 * `requestId` en base est le filet). Les refus sont des issues, jamais des exceptions.
 */
export class CreateWorkflowFromAgent {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(request: AgentWorkflowCreationRequest): Promise<AgentActionOutcome> {
    return this.uow.run(async (tx): Promise<AgentActionOutcome> => {
      const known = await tx.tasks.get(request.taskId);
      const stepAgents = request.action.steps.map((step) => step.agentId);
      await lockOfficesThenAgents(tx, {
        officeIds: known ? [known.officeId] : [],
        agentIds: stepAgents,
      });
      // La source est verrouillée en dernier, puis tout ce qui en dépend est relu sous ce verrou.
      const source = known ? await tx.tasks.getForUpdate(request.taskId) : null;

      const existing = await tx.workflows.findByAgentRequest(request.requestId);
      if (existing) {
        const sameRequest =
          existing.createdByAgent?.sourceTaskId === request.taskId &&
          existing.createdByAgent.agentId === request.agentId;
        return sameRequest
          ? done(existing.id)
          : {
              status: "refused",
              code: "invalid_action",
              message: "Cette demande a déjà servi à une autre action.",
            };
      }

      const now = this.clock.now();
      const agents = await tx.agents.list();
      const created = createAgentWorkflow({ id: this.ids.newId(), now }, request, {
        source,
        createdCount: await tx.workflows.countCreatedFromSource(request.taskId),
        agents,
      });
      if (!created.ok) return { status: "refused", ...created.error };

      const workflow = created.value;
      await tx.workflows.save(workflow);
      const creator = agents.find((agent) => agent.id === request.agentId);
      await recordActivity(
        tx,
        this.ids,
        agentCreatedWorkflowActivity(
          workflow,
          { id: request.agentId, name: creator?.name ?? "Un agent" },
          // `createAgentWorkflow` a vérifié que la source existe.
          source as NonNullable<typeof source>,
          now,
        ),
      );
      return done(workflow.id);
    });
  }
}
