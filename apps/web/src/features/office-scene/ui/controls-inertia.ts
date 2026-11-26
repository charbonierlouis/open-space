/** Forme minimale des contrôles (OrbitControls) dont le vidage d'inertie a besoin. */
export interface DampedControls {
  enableDamping: boolean;
  update(): void;
}

/**
 * Applique d'un coup le reste d'inertie (pan, rotation) des contrôles amortis : une mise à jour avec
 * l'amortissement coupé consomme le déplacement en attente, qui sinon continuerait à pousser la
 * cible après un recadrage direct (« Voir tout l'étage » ne retombait pas sur le cadrage initial
 * après un pan). À appeler **avant** de poser la cible du cadrage.
 */
export function flushInertia(controls: DampedControls): void {
  const damping = controls.enableDamping;
  controls.enableDamping = false;
  try {
    controls.update();
  } finally {
    controls.enableDamping = damping;
  }
}
