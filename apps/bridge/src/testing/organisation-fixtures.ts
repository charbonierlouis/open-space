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
