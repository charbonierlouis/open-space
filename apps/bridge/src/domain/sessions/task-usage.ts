import type { TaskUsage } from "@open-space/shared/domain";

/** Consommation de deux sessions du moteur pour une même tâche, avant et après une pause (#422). */
export function addUsage(before: TaskUsage | undefined, after: TaskUsage): TaskUsage {
  if (before === undefined) return after;
  return { ...followingTurn(before, after), costUsd: before.costUsd + after.costUsd };
}

/**
 * Consommation de deux tours successifs d'une même session du moteur (#420) : jetons, tours et durée
 * s'additionnent ; le coût rapporté par le moteur est déjà cumulé depuis le début de la session.
 */
export function followingTurn(previous: TaskUsage | undefined, latest: TaskUsage): TaskUsage {
  if (previous === undefined) return latest;
  return {
    inputTokens: previous.inputTokens + latest.inputTokens,
    outputTokens: previous.outputTokens + latest.outputTokens,
    cacheReadInputTokens: previous.cacheReadInputTokens + latest.cacheReadInputTokens,
    cacheCreationInputTokens: previous.cacheCreationInputTokens + latest.cacheCreationInputTokens,
    durationMs: previous.durationMs + latest.durationMs,
    numTurns: previous.numTurns + latest.numTurns,
    costUsd: Math.max(previous.costUsd, latest.costUsd),
  };
}
