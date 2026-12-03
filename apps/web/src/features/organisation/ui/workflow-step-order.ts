import type { WorkflowStep } from "../domain/workflow";

// Numéro d'une étape (#75) : une seule règle pour le mini-schéma, le récapitulatif de lancement, le suivi
// (« Étape 2 sur 3 ») et l'historique. C'est la place de l'étape dans le tableau, celle de l'éditeur
// (« Étape 2 »), à partir de 1 ; le départ est signalé à part, il n'est pas forcément la première.

/** Numéro (à partir de 1) de chaque étape, par identifiant. */
export function stepNumbers(steps: readonly Pick<WorkflowStep, "id">[]): Record<string, number> {
  return Object.fromEntries(steps.map((step, index) => [step.id, index + 1]));
}

/** Numéro d'une étape ; 0 si elle n'existe pas. */
export const stepNumber = (steps: readonly Pick<WorkflowStep, "id">[], stepId: string): number =>
  stepNumbers(steps)[stepId] ?? 0;
