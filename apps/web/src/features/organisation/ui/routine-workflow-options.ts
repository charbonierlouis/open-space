import type { Agent } from "../domain/agent";
import { groupOfStep, stepsToRepair, type Workflow } from "../domain/workflow";
import {
  groupCheckOf,
  launchAgentsOf,
  launchProblem,
  stepHolderLabel,
  type KnownGroups,
} from "./workflow-agents";

// Les workflows proposés à une routine (#235) : aperçu des étapes et, s'il ne peut pas se lancer, pourquoi.
// Même règle que « Utiliser » un workflow (`launchProblem`) : une routine n'en lance jamais un autre.

export interface WorkflowOption {
  readonly id: string;
  readonly name: string;
  /** Workflow par défaut : il se duplique avant de se lancer. */
  readonly builtin: boolean;
  readonly steps: readonly {
    readonly number: number;
    readonly title: string;
    readonly agent: string;
    /** L'étape n'a pas d'agent (jamais choisi, ou renvoyé), ou son groupe a été supprimé. */
    readonly broken: boolean;
  }[];
  /** Pourquoi la routine ne peut pas être enregistrée avec ce workflow ; `null` : prêt. */
  readonly problem: {
    readonly title: string;
    readonly message: string;
    /** Le refus affiché à l'enregistrement. */
    readonly block: string;
  } | null;
}

export const EMPTY_WORKFLOWS = {
  title: "Aucun workflow pour le moment",
  message: "Créez un workflow pour enchaîner plusieurs agents, puis revenez ici.",
  action: "Créer un workflow",
} as const;

const listed = (items: readonly string[]): string =>
  items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} et ${items.at(-1)}`;

function repairProblem(workflow: Workflow, broken: readonly number[]): WorkflowOption["problem"] {
  const many = broken.length > 1;
  const named = listed(broken.map((index) => `${index + 1} « ${workflow.steps[index]?.title} »`));
  const inGroup = broken.filter((index) => groupOfStep(workflow.steps[index] ?? {}) !== null);
  const lost =
    inGroup.length === 0
      ? "d'agent"
      : inGroup.length === broken.length
        ? "de groupe"
        : "de destinataire";
  const numbers = listed(broken.map((index) => String(index + 1)));
  return {
    title: "Ce workflow est à réparer",
    message: many
      ? `Les étapes ${named} n'ont plus ${lost}. Complétez-les dans l'éditeur de workflow avant d'enregistrer cette routine.`
      : `L'étape ${named} n'a plus ${lost}. Complétez-la dans l'éditeur de workflow avant d'enregistrer cette routine.`,
    block: `Enregistrement impossible : réparez d'abord ${many ? "les étapes" : "l'étape"} ${numbers}.`,
  };
}

const BUILTIN_PROBLEM = {
  title: "Ce workflow par défaut est à dupliquer",
  message:
    "Il ne se lance pas tel quel : dupliquez-le dans « Workflows », choisissez un agent pour chaque étape, puis revenez ici.",
  block: "Enregistrement impossible : dupliquez d'abord ce workflow par défaut.",
} as const;

const NO_OFFICE_PROBLEM = {
  title: "Un agent du workflow n'a pas de bureau",
  message: "Placez cet agent dans un bureau avant d'enregistrer cette routine.",
  block: "Enregistrement impossible : un agent du workflow n'a pas de bureau.",
} as const;

const EMPTY_GROUP_PROBLEM = {
  title: "Un groupe du workflow est vide",
  message: "Ajoutez un agent à ce groupe avant d'enregistrer cette routine.",
  block: "Enregistrement impossible : un groupe du workflow est vide.",
} as const;

/** Les workflows de l'entreprise d'abord, puis ceux par défaut, chacun dans l'ordre reçu. */
export function workflowOptions(
  workflows: readonly Workflow[],
  agents: readonly Pick<Agent, "id" | "name" | "kind" | "officeId">[],
  groups: KnownGroups = [],
): WorkflowOption[] {
  const { isAgent, withoutOffice } = launchAgentsOf(agents);
  const toOption = (workflow: Workflow): WorkflowOption => {
    const broken = stepsToRepair(workflow, isAgent, groupCheckOf(groups));
    const problem = launchProblem(workflow, isAgent, withoutOffice, groups);
    return {
      id: workflow.id,
      name: workflow.name,
      builtin: workflow.origin === "builtin",
      steps: workflow.steps.map((step, index) => ({
        number: index + 1,
        title: step.title,
        agent: stepHolderLabel(step, agents, groups, "Agent à choisir"),
        broken: broken.includes(index),
      })),
      problem:
        problem === null
          ? null
          : problem.kind === "repair"
            ? repairProblem(workflow, broken)
            : problem.kind === "builtin"
              ? BUILTIN_PROBLEM
              : problem.kind === "empty_group"
                ? EMPTY_GROUP_PROBLEM
                : NO_OFFICE_PROBLEM,
    };
  };
  return [
    ...workflows.filter((workflow) => workflow.origin === "custom"),
    ...workflows.filter((workflow) => workflow.origin === "builtin"),
  ].map(toOption);
}

export function optionLabel(option: WorkflowOption): string {
  if (option.builtin) return `${option.name} (par défaut, à dupliquer)`;
  return option.problem ? `${option.name} (à réparer)` : option.name;
}

/**
 * Ce que la liste montre ; vide : aucun workflow à lancer (ceux par défaut ne comptent pas, ils se
 * dupliquent d'abord), sauf si la routine en utilise déjà un.
 */
export const choosableWorkflows = (
  options: readonly WorkflowOption[],
  currentId: string,
): readonly WorkflowOption[] =>
  options.some((option) => !option.builtin || option.id === currentId) ? options : [];
