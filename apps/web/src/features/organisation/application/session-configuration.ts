import type { Agent } from "../domain/agent";
import type { AgentGroup } from "../domain/agent-group";
import { buildOrganisationContext, type OrganisationContext } from "../domain/agent-task-creation";
import { buildWorkflowContext } from "../domain/agent-workflow-actions";
import type { StepDispatchState } from "../domain/dispatch";
import type { Office } from "../domain/office";
import type { Task } from "../domain/task";
import type { Workflow } from "../domain/workflow";
import { isAwaitingDispatch, isRunActive, type WorkflowRun } from "../domain/workflow-run";
import type { OrganisationTransaction } from "./ports";

// Ce qu'une session reçoit, partagé par la répartition et par la reprise après une pause (#423).

/** État de l'étape d'un workflow actif pour `dispatchView` ; `null` hors workflow ou session en cours. */
export function stepDispatchState(run: WorkflowRun | undefined): StepDispatchState {
  if (!run || !isRunActive(run)) return null;
  if (isAwaitingDispatch(run)) return "awaiting";
  return run.status === "paused" ? "paused" : null;
}

/**
 * Joint le contexte d'organisation (#212) : équipe, bureaux, profondeur et budget restant de la
 * tâche, plus le catalogue des workflows et leurs budgets (#213). Rien quand elle ne peut pas créer
 * de tâche (profondeur maximale, budget épuisé).
 */
export async function withOrganisation<T extends object>(
  tx: OrganisationTransaction,
  assignment: T,
  task: Task,
  agents: readonly Agent[],
  offices: readonly Office[],
  workflows: readonly Workflow[],
  groups: readonly AgentGroup[],
): Promise<T & { readonly organisation?: OrganisationContext }> {
  const created = await tx.tasks.countCreatedFromSource(task.id);
  const context = buildOrganisationContext(task, created, agents, offices);
  if (!context) return assignment;
  const organisation = {
    ...context,
    workflows: buildWorkflowContext(
      workflows,
      agents,
      context.team,
      {
        created: await tx.workflows.countCreatedFromSource(task.id),
        started: await tx.workflowRuns.countStartedFromSource(task.id),
      },
      groups,
    ),
  };
  return { ...assignment, organisation };
}
