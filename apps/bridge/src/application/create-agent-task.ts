import { validateAgentTaskCreation } from "../domain/organisation/agent-task-creation";
import { describeOrganisation } from "../domain/organisation/describe-organisation";
import type { OrganisationContext } from "../domain/organisation/organisation-context";
import { TaskCreationBudget } from "../domain/organisation/task-creation-budget";
import type { AgentSession } from "../domain/sessions/agent-session";
import type { AgentActionDesk } from "./agent-action-desk";
import type { OrganisationCallbacks } from "./ports/agent-session-launcher";

/**
 * Outils d'organisation d'une session (#212) : `list_team` lit le contexte, `create_task` valide
 * l'entrée brute (non fiable) puis demande la création aux onglets. Jamais de demande
 * d'autorisation : ces outils sont exécutés sans demande (décision de l'utilisateur).
 */
export function organisationCallbacks(
  desk: Pick<AgentActionDesk, "request">,
  session: AgentSession,
  context: OrganisationContext,
): OrganisationCallbacks {
  const budget = new TaskCreationBudget(context.remainingTaskCreations);
  return {
    listTeam: () => ({ ok: true, text: describeOrganisation(context, budget.remaining) }),
    createTask: (input) => {
      const validation = validateAgentTaskCreation(input, context);
      if (!validation.ok) {
        return Promise.resolve({
          ok: false,
          message: `Création de tâche refusée : ${validation.message}.`,
        });
      }
      return desk.request(session, context, budget, validation.action);
    },
  };
}
