import type { PermissionRequest, SessionEvent } from "./session-events";

/** Demandes d'autorisation en attente, dans l'ordre d'arrivée. */
export type PendingPermissions = readonly PermissionRequest[];

export const EMPTY_PENDING: PendingPermissions = [];

/** Au plus ce nombre de demandes retenues : les plus anciennes (qui expirent les premières) cèdent la place. */
export const MAX_PENDING_PERMISSIONS = 50;

/**
 * Effet d'un événement sur les demandes en attente (fonction pure). Une demande déjà connue (le
 * bridge rejoue les demandes à chaque connexion) n'est pas dupliquée ; une résolution retire la
 * demande, quelle que soit l'issue ; la perte du lien vide tout. Renvoie la même référence quand
 * rien ne change.
 */
export function applyToPending(
  pending: PendingPermissions,
  event: SessionEvent,
): PendingPermissions {
  switch (event.type) {
    case "permission_requested": {
      if (pending.some((known) => known.requestId === event.request.requestId)) return pending;
      return [...pending, event.request].slice(-MAX_PENDING_PERMISSIONS);
    }
    case "permission_resolved":
      return pending.some((known) => known.requestId === event.requestId)
        ? pending.filter((known) => known.requestId !== event.requestId)
        : pending;
    case "unlinked":
      return pending.length === 0 ? pending : EMPTY_PENDING;
    default:
      return pending;
  }
}

/** Demandes encore valables à l'instant `now` : une demande expirée (`expiresAt` atteint) est écartée. */
export function activeRequests(pending: PendingPermissions, now: number): PermissionRequest[] {
  return pending.filter((request) => request.expiresAt > now);
}
