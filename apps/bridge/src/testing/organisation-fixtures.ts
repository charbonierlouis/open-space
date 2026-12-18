import type { OrganisationContext } from "../domain/organisation/organisation-context";

/** Contexte d'organisation de test : deux bureaux, trois agents, budget entier. */
export function organisationContext(over: Partial<OrganisationContext> = {}): OrganisationContext {
  return {
    offices: [
      { officeId: "o1", name: "Produit" },
      { officeId: "o2", name: "Ingénierie" },
    ],
    team: [
      { agentId: "a1", name: "Alice", role: "Cheffe de produit", officeId: "o1" },
      { agentId: "a2", name: "Bob", role: "Développeur", officeId: "o2" },
      { agentId: "a3", name: "Chloé", role: "", officeId: "o2" },
    ],
    sourceDepth: 0,
    remainingTaskCreations: 5,
    ...over,
  };
}

/** Workflows transmis à la session (#213) : un workflow de l'entreprise, budgets entiers. */
export function workflowsContext(
  over: Partial<NonNullable<OrganisationContext["workflows"]>> = {},
): NonNullable<OrganisationContext["workflows"]> {
  return {
    catalog: [
      {
        workflowId: "w1",
        name: "Revue de code",
        description: "Écrire puis relire",
        stepCount: 2,
        agentIds: ["a2", "a3"],
        needsRepair: false,
      },
    ],
    truncated: false,
    remainingWorkflowCreations: 2,
    remainingWorkflowStarts: 5,
    ...over,
  };
}

/** Brouillon de workflow valide tel que le modèle l'écrit (entrée brute de `create_workflow`). */
export const workflowDraftInput = {
  name: "Rédaction",
  description: "Écrire puis relire",
  startStepId: "s1",
  maxLoops: 2,
  steps: [
    {
      id: "s1",
      type: "work",
      title: "Écrire",
      instructions: "Écris le texte",
      agentId: "a2",
      next: { kind: "step", stepId: "s2" },
    },
    {
      id: "s2",
      type: "check",
      title: "Relire",
      instructions: "Relis le texte",
      agentId: "a3",
      onOk: { kind: "end" },
      onKo: { kind: "step", stepId: "s1" },
    },
  ],
};
