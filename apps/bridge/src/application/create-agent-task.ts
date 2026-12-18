import { validateAgentTaskCreation } from "../domain/organisation/agent-task-creation";
import {
  validateAgentWorkflowCreation,
  validateAgentWorkflowStart,
} from "../domain/organisation/agent-workflow-action";
import {
  describeOrganisation,
  describeWorkflows,
} from "../domain/organisation/describe-organisation";
import type { OrganisationContext } from "../domain/organisation/organisation-context";
import { TaskCreationBudget } from "../domain/organisation/task-creation-budget";
import { WorkflowSession } from "../domain/organisation/workflow-session";
import type { AgentSession } from "../domain/sessions/agent-session";
import type { AgentActionDesk } from "./agent-action-desk";
import type { OrganisationCallbacks, WorkflowCallbacks } from "./ports/agent-session-launcher";

/**
 * Outils d'organisation d'une session (#212, #213) : `list_team` lit le contexte, `create_task`,
 * `create_workflow` et `start_workflow` valident l'entrée brute (non fiable) puis demandent
 * l'action aux onglets ; `list_workflows` lit le catalogue. Les outils de workflows n'existent que
 * si le contexte porte `workflows`. Jamais de demande d'autorisation : ces outils sont exécutés sans
 * demande (décision de l'utilisateur).
 */
export function organisationCallbacks(
  desk: Pick<AgentActionDesk, "request">,
  session: AgentSession,
  context: OrganisationContext,
): OrganisationCallbacks {
  const budget = new TaskCreationBudget(context.remainingTaskCreations);
  const workflows =
    context.workflows === undefined
      ? undefined
      : new WorkflowSession(
          context.workflows.remainingWorkflowCreations,
          context.workflows.remainingWorkflowStarts,
        );
  const refused = (prefix: string, message: string) =>
    Promise.resolve({ ok: false as const, message: `${prefix} : ${message}.` });
  return {
    listTeam: () => ({ ok: true, text: describeOrganisation(context, budget.remaining) }),
    createTask: (input) => {
      const validation = validateAgentTaskCreation(input, context);
      if (!validation.ok) return refused("Création de tâche refusée", validation.message);
      return desk.request(session, context, budget, validation.action, workflows);
    },
    ...(workflows === undefined ? {} : { workflows: workflowCallbacks() }),
  };

  function workflowCallbacks(): WorkflowCallbacks {
    const state = workflows!;
    return {
      listWorkflows: () => ({ ok: true, text: describeWorkflows(context, state) }),
      createWorkflow: (input) => {
        const validation = validateAgentWorkflowCreation(input, context);
        if (!validation.ok) return refused("Création de workflow refusée", validation.message);
        return desk.request(session, context, budget, validation.action, state);
      },
      startWorkflow: (input) => {
        const validation = validateAgentWorkflowStart(input, session.taskId);
        if (!validation.ok) return refused("Lancement de workflow refusé", validation.message);
        return desk.request(session, context, budget, validation.action, state);
      },
    };
  }
}
