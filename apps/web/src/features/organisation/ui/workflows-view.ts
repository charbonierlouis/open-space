import type { CompanyApiFailure } from "../application/company-api";
import { stepsToRepair, type AgentCheck, type Workflow } from "../domain/workflow";
import type { Agent } from "../domain/agent";
import type { TaskView } from "../domain/task";
import { workflowOriginView, type WorkflowOrigin } from "./agent-origin-view";
import { groupCheckOf, launchProblem, type KnownGroups } from "./workflow-agents";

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
  /** Une étape a perdu son agent ou son groupe, ou n'en a pas : à réparer, le lancement est refusé. */
  readonly needsRepair: boolean;
  /** « Créé par Ada » et « depuis « … » » : workflow créé par un agent (#213) ; `null` sinon. */
  readonly origin: WorkflowOrigin | null;
  /** « Utiliser » (#75) : copie à compléter pour un workflow par défaut, choix d'une tâche pour un des miens. */
  readonly use: {
    readonly mode: "duplicate" | "launch";
    readonly disabled: boolean;
    readonly hint: string | null;
  };
}

export const USE_REPAIR_HINT = "À réparer : modifiez-le pour choisir à qui confier ses étapes.";

const plural = (count: number, one: string, many: string) => `${count} ${count > 1 ? many : one}`;

export function stepCountSummary(steps: number, checks: number): string {
  const base = plural(steps, "étape", "étapes");
  return checks > 0 ? `${base} dont ${plural(checks, "contrôle", "contrôles")}` : base;
}

/** « Utiliser » : la même règle que le dialogue de lancement (`launchProblem`), jamais proposé s'il sera refusé. */
function usageOf(
  workflow: Workflow,
  isAgent: AgentCheck,
  withoutOffice: readonly string[],
  groups: KnownGroups,
): WorkflowCard["use"] {
  if (workflow.origin === "builtin") return { mode: "duplicate", disabled: false, hint: null };
  const problem = launchProblem(workflow, isAgent, withoutOffice, groups);
  if (problem === null) return { mode: "launch", disabled: false, hint: null };
  return {
    mode: "launch",
    disabled: true,
    hint: problem.kind === "repair" ? USE_REPAIR_HINT : problem.reason,
  };
}

/** Ce qu'il faut pour nommer l'origine d'un workflow créé par un agent : tâches et agents chargés. */
export interface OriginContext {
  readonly tasks: readonly TaskView[];
  readonly agents: readonly Agent[];
}

const toCard = (
  workflow: Workflow,
  isAgent: AgentCheck,
  withoutOffice: readonly string[],
  context: OriginContext,
  groups: KnownGroups,
): WorkflowCard => {
  const needsRepair = stepsToRepair(workflow, isAgent, groupCheckOf(groups)).length > 0;
  return {
    id: workflow.id,
    name: workflow.name,
    description: workflow.description,
    summary: stepCountSummary(
      workflow.steps.length,
      workflow.steps.filter((step) => step.type === "check").length,
    ),
    editable: workflow.origin === "custom",
    deletable: workflow.origin === "custom",
    needsRepair,
    origin: workflowOriginView(workflow, context.tasks, context.agents),
    use: usageOf(workflow, isAgent, withoutOffice, groups),
  };
};

/** « Par défaut » (du code) et « Mes workflows » (de l'entreprise), chacun dans l'ordre reçu. */
export function workflowSections(
  workflows: readonly Workflow[],
  isAgent: AgentCheck,
  /** Identifiants des agents qui ne sont dans aucun bureau (le lancement les refuse). */
  withoutOffice: readonly string[] = [],
  context: OriginContext = { tasks: [], agents: [] },
  groups: KnownGroups = [],
): {
  defaults: WorkflowCard[];
  mine: WorkflowCard[];
} {
  return {
    defaults: workflows
      .filter((w) => w.origin === "builtin")
      .map((w) => toCard(w, isAgent, withoutOffice, context, groups)),
    mine: workflows
      .filter((w) => w.origin === "custom")
      .map((w) => toCard(w, isAgent, withoutOffice, context, groups)),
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
