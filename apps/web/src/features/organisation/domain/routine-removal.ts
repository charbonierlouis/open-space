import type { Id } from "@open-space/shared/domain";
import type { Routine } from "./routine";

// Routines supprimées avec un agent ou un bureau (#122) : la même règle que le serveur, pour
// prévenir l'utilisateur avant l'action.

/** Renvoyer un agent supprime les routines qui lui sont confiées. */
export function routinesRemovedByDismissal<T extends Pick<Routine, "assignee">>(
  routines: readonly T[],
  agentId: Id,
): T[] {
  return routines.filter(
    (routine) => routine.assignee.kind === "agent" && routine.assignee.agentId === agentId,
  );
}

/**
 * Fermer un bureau supprime les routines qui y sont rangées, sauf celle d'un agent parti dans un autre
 * bureau : elle suit l'agent. `agents` : les agents connus, avec leur bureau actuel (`null` : aucun).
 */
export function routinesRemovedByOfficeClosure<T extends Pick<Routine, "assignee" | "officeId">>(
  routines: readonly T[],
  officeId: Id,
  agents: readonly { readonly id: Id; readonly officeId: Id | null }[],
): T[] {
  return routines.filter((routine) => {
    if (routine.officeId !== officeId) return false;
    if (routine.assignee.kind !== "agent") return true;
    const { agentId } = routine.assignee;
    const home = agents.find((agent) => agent.id === agentId)?.officeId ?? null;
    return home === null || home === officeId;
  });
}
