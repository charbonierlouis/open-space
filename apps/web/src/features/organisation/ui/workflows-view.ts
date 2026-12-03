import type { CompanyApiFailure } from "../application/company-api";
import type { Workflow } from "../domain/workflow";

// Modèle de vue de la fenêtre « Workflows » (#74) : sections, résumés et textes, purs.

export interface WorkflowCard {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /** « 3 étapes dont 1 contrôle ». */
  readonly summary: string;
  /** Les workflows par défaut se dupliquent, ils ne se modifient ni ne se suppriment. */
  readonly editable: boolean;
  readonly deletable: boolean;
}

const plural = (count: number, one: string, many: string) => `${count} ${count > 1 ? many : one}`;

export function stepCountSummary(steps: number, checks: number): string {
  const base = plural(steps, "étape", "étapes");
  return checks > 0 ? `${base} dont ${plural(checks, "contrôle", "contrôles")}` : base;
}

const toCard = (workflow: Workflow): WorkflowCard => ({
  id: workflow.id,
  name: workflow.name,
  description: workflow.description,
  summary: stepCountSummary(
    workflow.steps.length,
    workflow.steps.filter((step) => step.type === "check").length,
  ),
  editable: workflow.origin === "custom",
  deletable: workflow.origin === "custom",
});

/** « Par défaut » (du code) et « Mes workflows » (de l'entreprise), chacun dans l'ordre reçu. */
export function workflowSections(workflows: readonly Workflow[]): {
  defaults: WorkflowCard[];
  mine: WorkflowCard[];
} {
  return {
    defaults: workflows.filter((w) => w.origin === "builtin").map(toCard),
    mine: workflows.filter((w) => w.origin === "custom").map(toCard),
  };
}

export const upsertWorkflow = (list: readonly Workflow[], workflow: Workflow): Workflow[] =>
  list.some((item) => item.id === workflow.id)
    ? list.map((item) => (item.id === workflow.id ? workflow : item))
    : [...list, workflow];

export const removeWorkflow = (list: readonly Workflow[], id: string): Workflow[] =>
  list.filter((item) => item.id !== id);

export const emptyMineMessage =
  "Vous n'avez pas encore de workflow. Créez-en un, ou dupliquez un workflow par défaut pour l'adapter.";

export const deleteCopy = (workflow: Pick<Workflow, "name">) => ({
  title: `Supprimer « ${workflow.name} » ?`,
  body: "Ce workflow sera supprimé définitivement. Cette action ne peut pas être annulée.",
  keepLabel: "Garder",
  confirmLabel: "Supprimer",
});

export function failureMessage(failure: CompanyApiFailure): string {
  switch (failure.kind) {
    case "rejected":
      return failure.message;
    case "unauthenticated":
      return "Votre session a expiré : reconnectez-vous.";
    case "unavailable":
      return "Le service ne répond pas. Réessayez dans un instant.";
  }
}
