import type { Continuation, Workflow, WorkflowStep } from "../domain/workflow";

// Mini-schéma des étapes d'un workflow (#75) : les étapes dans l'ordre du parcours depuis le départ, avec
// leurs suites (« Ensuite » pour un travail, « Si c'est bon » / « Si ce n'est pas bon » pour un contrôle).
// Données pures : le composant les dessine, et `schemaAriaLabel` en donne l'équivalent en texte.

export type SchemaTarget =
  | { readonly kind: "end" }
  | { readonly kind: "step"; readonly position: number; readonly title: string };

export interface SchemaBranch {
  readonly label: "Ensuite" | "Si c'est bon" | "Si ce n'est pas bon";
  readonly target: SchemaTarget;
  /** La suite revient sur une étape déjà passée (ou sur elle-même) : une boucle de correction. */
  readonly loop: boolean;
}

export interface SchemaStep {
  readonly id: string;
  readonly position: number;
  readonly title: string;
  readonly type: WorkflowStep["type"];
  readonly branches: readonly SchemaBranch[];
}

const successors = (step: WorkflowStep): Continuation[] =>
  step.type === "work" ? [step.next] : [step.onOk, step.onKo];

/** Ordre du parcours en largeur depuis le départ ; les étapes inaccessibles (interdites par le domaine) suivent. */
function orderedSteps(workflow: Pick<Workflow, "steps" | "startStepId">): WorkflowStep[] {
  const byId = new Map(workflow.steps.map((step) => [step.id, step]));
  const order: WorkflowStep[] = [];
  const seen = new Set<string>();
  const queue = [workflow.startStepId];
  while (queue.length > 0) {
    const id = queue.shift() as string;
    const step = byId.get(id);
    if (!step || seen.has(id)) continue;
    seen.add(id);
    order.push(step);
    for (const next of successors(step)) if (next.kind === "step") queue.push(next.stepId);
  }
  return [...order, ...workflow.steps.filter((step) => !seen.has(step.id))];
}

export function workflowSchema(workflow: Pick<Workflow, "steps" | "startStepId">): SchemaStep[] {
  const ordered = orderedSteps(workflow);
  const positionOf = new Map(ordered.map((step, index) => [step.id, index + 1]));
  const target = (continuation: Continuation): SchemaTarget => {
    if (continuation.kind === "end") return { kind: "end" };
    const found = ordered.find((step) => step.id === continuation.stepId);
    return {
      kind: "step",
      position: positionOf.get(continuation.stepId) ?? 0,
      title: found?.title ?? continuation.stepId,
    };
  };
  const branch = (
    label: SchemaBranch["label"],
    continuation: Continuation,
    from: number,
  ): SchemaBranch => {
    const to = target(continuation);
    return { label, target: to, loop: to.kind === "step" && to.position <= from };
  };
  return ordered.map((step, index) => {
    const position = index + 1;
    return {
      id: step.id,
      position,
      title: step.title,
      type: step.type,
      branches:
        step.type === "work"
          ? [branch("Ensuite", step.next, position)]
          : [
              branch("Si c'est bon", step.onOk, position),
              branch("Si ce n'est pas bon", step.onKo, position),
            ],
    };
  });
}

const describeTarget = (branch: SchemaBranch): string =>
  branch.target.kind === "end"
    ? "fin"
    : `${branch.loop ? "retour à " : ""}${branch.target.position}. ${branch.target.title}`;

/** Le schéma en phrases : une par étape, pour les lecteurs d'écran. */
export function schemaAriaLabel(
  workflow: Pick<Workflow, "name" | "steps" | "startStepId">,
): string {
  const parts = workflowSchema(workflow).map((step) => {
    const kind = step.type === "check" ? "contrôle" : "travail";
    const branches = step.branches
      .map(
        (branch) =>
          `${branch.label.charAt(0).toLocaleLowerCase("fr")}${branch.label.slice(1)} ${describeTarget(branch)}`,
      )
      .join(", ");
    return `${step.position}. ${step.title} (${kind}), ${branches}`;
  });
  return `Schéma de « ${workflow.name} » : ${parts.join(" ; ")}.`;
}
