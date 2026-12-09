// Règle des mises à jour de l'application de bureau (#81) : pure, sans Electron.

/** Décision avant de redémarrer pour installer une mise à jour téléchargée. */
export type UpdateRestartDecision =
  | { kind: "restart" }
  /** `runningAgents` : agents au travail, `null` si leur nombre est inconnu. */
  | { kind: "wait"; runningAgents: number | null };

/**
 * Jamais de redémarrage pendant qu'un agent travaille : le redémarrage interromprait sa tâche. Un
 * nombre inconnu (hôte du bridge muet) compte comme « des agents travaillent », par prudence.
 */
export function decideUpdateRestart(runningAgents: number | null): UpdateRestartDecision {
  return runningAgents === 0 ? { kind: "restart" } : { kind: "wait", runningAgents };
}
