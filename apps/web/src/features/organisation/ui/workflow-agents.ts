import type { Agent } from "../domain/agent";
import {
  stepsToRepair,
  workflowAgentChecker,
  type AgentCheck,
  type Workflow,
} from "../domain/workflow";

// Ce qui empêche de lancer un workflow (#75), au même endroit pour la carte de la boutique (« Utiliser »)
// et pour le dialogue de lancement : les deux ne peuvent pas se contredire.

export const BUILTIN_REASON = "Dupliquez-le pour choisir ses agents";
export const REPAIR_REASON = "À réparer";
export const NO_OFFICE_REASON =
  "Agent sans bureau : placez-le dans un bureau pour lancer ce workflow.";

export type LaunchProblem = "builtin" | "repair" | "no_office";

/** Pourquoi le workflow ne se lance pas, ou `null`. Le moteur refuse un agent sans bureau (`steps.N.agentId`). */
export function launchProblem(
  workflow: Pick<Workflow, "origin" | "steps">,
  isAgent: AgentCheck,
  withoutOffice: readonly string[],
): { kind: LaunchProblem; reason: string } | null {
  if (workflow.origin === "builtin") return { kind: "builtin", reason: BUILTIN_REASON };
  if (stepsToRepair(workflow, isAgent).length > 0) return { kind: "repair", reason: REPAIR_REASON };
  if (
    workflow.steps.some((step) => step.agentId !== null && withoutOffice.includes(step.agentId))
  ) {
    return { kind: "no_office", reason: NO_OFFICE_REASON };
  }
  return null;
}

/** Les deux entrées de `launchProblem` tirées de la liste des agents de l'entreprise. */
export function launchAgentsOf(agents: readonly Pick<Agent, "id" | "kind" | "officeId">[]): {
  isAgent: AgentCheck;
  withoutOffice: string[];
} {
  return {
    isAgent: workflowAgentChecker(agents),
    withoutOffice: agents.filter((agent) => agent.officeId === null).map((agent) => agent.id),
  };
}
