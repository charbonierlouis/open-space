import type { Id } from "@open-space/shared/domain";
import type { CompanyApiFailure } from "../application/company-api";
import type { Agent } from "../domain/agent";
import { isRunningElsewhere, type TaskView } from "../domain/task";
import type { Workflow, WorkflowStep } from "../domain/workflow";
import {
  launchAgentsOf,
  launchProblem,
  stepHolderLabel,
  type KnownGroups,
} from "./workflow-agents";
import { stepNumbers } from "./workflow-step-order";
import { failureMessage, stepCountSummary } from "./workflows-view";

// Modèle de vue du lancement d'un workflow sur une tâche (#75) : quels workflows sont lançables, le
// récapitulatif des étapes avec leurs agents, les tâches à confier, et les erreurs du serveur en clair.
// Chaque étape désigne déjà son agent (#74) : le lancement ne demande rien d'autre que le workflow.

export interface LaunchChoice {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly summary: string;
  readonly launchable: boolean;
  /** Pourquoi le workflow n'est pas lançable ; nul quand il l'est. */
  readonly reason: string | null;
}

function toChoice(
  workflow: Workflow,
  agents: ReturnType<typeof launchAgentsOf>,
  groups: KnownGroups,
): LaunchChoice {
  const reason =
    launchProblem(workflow, agents.isAgent, agents.withoutOffice, groups)?.reason ?? null;
  return {
    id: workflow.id,
    name: workflow.name,
    description: workflow.description,
    summary: stepCountSummary(
      workflow.steps.length,
      workflow.steps.filter((step) => step.type === "check").length,
    ),
    launchable: reason === null,
    reason,
  };
}

/** Les workflows proposés au lancement : les lançables d'abord, les autres désactivés avec leur raison. */
export function launchChoices(
  workflows: readonly Workflow[],
  agents: readonly Pick<Agent, "id" | "kind" | "officeId">[],
  groups: KnownGroups = [],
): LaunchChoice[] {
  const known = launchAgentsOf(agents);
  const choices = workflows.map((workflow) => toChoice(workflow, known, groups));
  return [...choices.filter((c) => c.launchable), ...choices.filter((c) => !c.launchable)];
}

export interface RecapStep {
  readonly position: number;
  readonly title: string;
  readonly kind: "Travail" | "Contrôle";
  readonly agent: string;
}

export interface LaunchRecap {
  readonly name: string;
  readonly steps: readonly RecapStep[];
  readonly loops: string;
}

/** Ce qui va se passer : les étapes dans l'ordre où elles sont écrites, chacune avec son agent ou son groupe. */
export function launchRecap(
  workflow: Pick<Workflow, "name" | "steps" | "maxLoops">,
  agents: readonly Pick<Agent, "id" | "name">[],
  groups: KnownGroups = [],
): LaunchRecap {
  const numbers = stepNumbers(workflow.steps);
  return {
    name: workflow.name,
    steps: workflow.steps.map((step) => ({
      position: numbers[step.id] ?? 0,
      title: step.title,
      kind: step.type === "check" ? "Contrôle" : "Travail",
      agent: stepHolderLabel(step, agents, groups, "un agent retiré"),
    })),
    loops: `Jusqu'à ${workflow.maxLoops} ${workflow.maxLoops > 1 ? "tours" : "tour"} de correction avant de vous redonner la main.`,
  };
}

export interface TaskChoice {
  readonly id: Id;
  readonly title: string;
  readonly column: "Boîte à idées" | "À faire";
}

export const LAUNCH_EMPTY_TASKS =
  "Aucune tâche à confier : notez une idée dans la boîte à idées ou confiez une tâche dans « À faire » depuis le tableau des tâches.";

/** Les tâches qu'un workflow peut prendre : Backlog et À faire (pas celles qui tournent déjà ailleurs), les plus anciennes d'abord. */
export function launchableTasks(tasks: readonly TaskView[]): TaskChoice[] {
  return tasks
    .filter(
      (task) => (task.status === "backlog" || task.status === "todo") && !isRunningElsewhere(task),
    )
    .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
    .map((task) => ({
      id: task.id,
      title: task.title,
      column: task.status === "backlog" ? "Boîte à idées" : "À faire",
    }));
}

const STEP_AGENT_FIELD = /^steps\.(\d+)\.agentId$/;

/**
 * Le message d'un refus du serveur (lancement, relance, arrêt) : une phrase claire pour les cas connus
 * (`workflow_not_launchable`, `workflow_run_active`, l'agent d'une étape `steps.N.agentId`…), sinon le
 * message du serveur. `steps` nomme l'étape fautive.
 */
export function workflowFailureMessage(
  failure: CompanyApiFailure,
  steps: readonly Pick<WorkflowStep, "title">[] = [],
): string {
  if (failure.kind !== "rejected") return failureMessage(failure);
  switch (failure.code) {
    case "workflow_not_launchable":
      return "Ce workflow ne se lance pas tel quel : dupliquez-le pour choisir les agents de ses étapes.";
    case "workflow_run_active":
      return "Cette tâche a déjà un workflow en cours. Suivez-le depuis sa carte, ou arrêtez-le.";
    case "not_found":
      return "Cette tâche n'existe plus ou n'a pas de workflow.";
    case "unknown_reference":
      if (failure.field === "workflowId") return "Ce workflow n'existe plus : rechargez la liste.";
  }
  const match = failure.field === undefined ? null : STEP_AGENT_FIELD.exec(failure.field);
  const title = match ? steps[Number(match[1])]?.title : undefined;
  if (match && title !== undefined && !failure.message.includes(`« ${title} »`)) {
    return `Étape ${Number(match[1]) + 1} « ${title} » : ${failure.message}`;
  }
  return failure.message;
}
