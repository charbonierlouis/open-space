import type { SessionCompleted } from "./session-message";
import { followingTurn } from "./task-usage";

/**
 * Fin de tâche après un tour de plus (#420) : le compte rendu des tours précédents est gardé, la
 * réponse au message le suit (c'est lui que reçoit l'étape de workflow suivante).
 */
export function followingCompletion(
  previous: SessionCompleted | undefined,
  latest: SessionCompleted,
): SessionCompleted {
  if (previous === undefined) return latest;
  return {
    ...latest,
    result: [previous.result, latest.result].filter((text) => text !== "").join("\n\n"),
    usage: followingTurn(previous.usage, latest.usage),
  };
}
