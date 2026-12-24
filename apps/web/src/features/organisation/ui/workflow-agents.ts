import type { Agent } from "../domain/agent";
import type { AgentGroup } from "../domain/agent-group";
import {
  groupOfStep,
  stepsToRepair,
  workflowAgentChecker,
  workflowGroupChecker,
  type AgentCheck,
  type GroupCheck,
  type Workflow,
  type WorkflowStep,
} from "../domain/workflow";

// Ce qui empêche de lancer un workflow (#75), au même endroit pour la carte de la boutique (« Utiliser »)
// et pour le dialogue de lancement : les deux ne peuvent pas se contredire.

export const BUILTIN_REASON = "Dupliquez-le pour choisir ses agents";
export const REPAIR_REASON = "À réparer";
export const NO_OFFICE_REASON =
  "Agent sans bureau : placez-le dans un bureau pour lancer ce workflow.";

export type LaunchProblem = "builtin" | "repair" | "no_office" | "empty_group";

/** Les groupes de l'entreprise (#418) ; `null` : pas encore lus, ou illisibles. */
export type KnownGroups = readonly Pick<AgentGroup, "id" | "name" | "memberIds">[] | null;

/** Tant que les groupes ne sont pas connus, aucun ne passe pour « supprimé » : le serveur tranchera. */
export const groupCheckOf = (groups: KnownGroups): GroupCheck =>
  groups === null ? () => true : workflowGroupChecker(groups);

/** « Groupe Développeurs », « Groupe supprimé », ou « Groupe » quand les groupes ne sont pas connus. */
export function groupLabel(groupId: string, groups: KnownGroups): string {
  if (groups === null) return "Groupe";
  const group = groups.find((candidate) => candidate.id === groupId);
  return group ? `Groupe ${group.name}` : "Groupe supprimé";
}

/** À qui l'étape est confiée : son groupe, ou le nom de son agent (`missing` s'il n'existe plus). */
export function stepHolderLabel(
  step: Pick<WorkflowStep, "agentId" | "groupId">,
  agents: readonly Pick<Agent, "id" | "name">[],
  groups: KnownGroups,
  missing: string,
): string {
  const groupId = groupOfStep(step);
  if (groupId !== null) return groupLabel(groupId, groups);
  return agents.find((agent) => agent.id === step.agentId)?.name ?? missing;
}

/** Pourquoi le workflow ne se lance pas, ou `null`. Le moteur refuse un agent sans bureau (`steps.N.agentId`). */
export function launchProblem(
  workflow: Pick<Workflow, "origin" | "steps">,
  isAgent: AgentCheck,
  withoutOffice: readonly string[],
  groups: KnownGroups = [],
): { kind: LaunchProblem; reason: string } | null {
  if (workflow.origin === "builtin") return { kind: "builtin", reason: BUILTIN_REASON };
  if (stepsToRepair(workflow, isAgent, groupCheckOf(groups)).length > 0) {
    return { kind: "repair", reason: REPAIR_REASON };
  }
  if (
    workflow.steps.some((step) => step.agentId !== null && withoutOffice.includes(step.agentId))
  ) {
    return { kind: "no_office", reason: NO_OFFICE_REASON };
  }
  const empty = groups?.find(
    (group) =>
      group.memberIds.length === 0 && workflow.steps.some((step) => groupOfStep(step) === group.id),
  );
  if (empty) {
    return {
      kind: "empty_group",
      reason: `Groupe « ${empty.name} » vide : ajoutez-lui un agent pour lancer ce workflow.`,
    };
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
