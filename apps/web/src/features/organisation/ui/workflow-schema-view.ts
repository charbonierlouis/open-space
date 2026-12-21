import type { Continuation, Workflow, WorkflowStep } from "../domain/workflow";
import { stepNumbers } from "./workflow-step-order";

// Mini-schéma des étapes d'un workflow (#75) : les étapes dans l'ordre de l'éditeur (la numérotation du
// lancement et du suivi, `workflow-step-order.ts`), le départ signalé, et pour chaque étape ses suites
// (« Ensuite » pour un travail, « Si c'est bon » / « Si ce n'est pas bon » pour un contrôle). Données pures :
// le composant les dessine, et `schemaAriaLabel` en donne l'équivalent en texte.

export type SchemaTarget =
  | { readonly kind: "end" }
  | { readonly kind: "step"; readonly position: number; readonly title: string };

export interface SchemaBranch {
  readonly label: "Ensuite" | "Si c'est bon" | "Si ce n'est pas bon";
  readonly target: SchemaTarget;
  /** La suite revient sur une étape encore en cours de parcours (ou sur elle-même) : une boucle de correction. */
  readonly loop: boolean;
}

export interface SchemaStep {
  readonly id: string;
  readonly position: number;
  readonly title: string;
  readonly type: WorkflowStep["type"];
  /** L'étape par laquelle le workflow commence (pas forcément la première du tableau). */
  readonly start: boolean;
  readonly branches: readonly SchemaBranch[];
}

/** Une étape en cours de saisie n'a pas encore de titre : le schéma l'écrit quand même. */
const titled = (title: string | undefined): string => title?.trim() || "Étape sans titre";

const successors = (step: WorkflowStep): Continuation[] =>
  step.type === "work" ? [step.next] : [step.onOk, step.onKo];

/**
 * Les suites qui reviennent en arrière : un parcours en profondeur depuis le départ ; une suite qui mène à
 * une étape encore « ouverte » (ancêtre du parcours en cours) ferme une boucle. Une étape déjà terminée
 * qu'on rejoint par un autre chemin n'en est pas une. Clés : « étape->étape ».
 */
function loopEdges(workflow: Pick<Workflow, "steps" | "startStepId">): Set<string> {
  const byId = new Map(workflow.steps.map((step) => [step.id, step]));
  const loops = new Set<string>();
  const done = new Set<string>();
  const open = new Set<string>();
  const visit = (id: string) => {
    const step = byId.get(id);
    if (!step || done.has(id)) return;
    open.add(id);
    for (const next of successors(step)) {
      if (next.kind !== "step") continue;
      if (open.has(next.stepId)) loops.add(`${id}->${next.stepId}`);
      else visit(next.stepId);
    }
    open.delete(id);
    done.add(id);
  };
  visit(workflow.startStepId);
  // Les étapes inaccessibles (interdites par le domaine) sont parcourues quand même.
  for (const step of workflow.steps) visit(step.id);
  return loops;
}

export function workflowSchema(workflow: Pick<Workflow, "steps" | "startStepId">): SchemaStep[] {
  const numbers = stepNumbers(workflow.steps);
  const loops = loopEdges(workflow);
  const titleOf = (id: string) => titled(workflow.steps.find((step) => step.id === id)?.title);
  const branch = (
    label: SchemaBranch["label"],
    continuation: Continuation,
    from: string,
  ): SchemaBranch =>
    continuation.kind === "end"
      ? { label, target: { kind: "end" }, loop: false }
      : {
          label,
          target: {
            kind: "step",
            position: numbers[continuation.stepId] ?? 0,
            title: titleOf(continuation.stepId),
          },
          loop: loops.has(`${from}->${continuation.stepId}`),
        };
  return workflow.steps.map((step) => ({
    id: step.id,
    position: numbers[step.id] ?? 0,
    title: titled(step.title),
    type: step.type,
    start: step.id === workflow.startStepId,
    branches:
      step.type === "work"
        ? [branch("Ensuite", step.next, step.id)]
        : [
            branch("Si c'est bon", step.onOk, step.id),
            branch("Si ce n'est pas bon", step.onKo, step.id),
          ],
  }));
}

/** « fin », « 3. Corriger » ou « retour à 2. Relire » : où mène une suite. */
export const describeTarget = (branch: SchemaBranch): string =>
  branch.target.kind === "end"
    ? "fin"
    : `${branch.loop ? "retour à " : ""}${branch.target.position}. ${branch.target.title}`;

/** Le schéma en phrases : une par étape, pour les lecteurs d'écran. */
export function schemaAriaLabel(
  workflow: Pick<Workflow, "name" | "steps" | "startStepId">,
): string {
  const parts = workflowSchema(workflow).map((step) => {
    const kind = step.type === "check" ? "contrôle" : "travail";
    const where = step.start ? `${kind}, départ` : kind;
    const branches = step.branches
      .map(
        (branch) =>
          `${branch.label.charAt(0).toLocaleLowerCase("fr")}${branch.label.slice(1)} ${describeTarget(branch)}`,
      )
      .join(", ");
    return `${step.position}. ${step.title} (${where}), ${branches}`;
  });
  return `Schéma de « ${workflow.name} » : ${parts.join(" ; ")}.`;
}
