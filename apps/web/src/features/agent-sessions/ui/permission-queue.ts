import type { PermissionRequest } from "@/features/agent-sessions/domain/session-events";

/** Demande suivie dans la fenêtre : son identifiant, et sa place au cas où elle disparaîtrait. */
export interface Focus {
  readonly id: string;
  readonly index: number;
}

/**
 * Demande à annoncer par la notification : la plus ancienne que « Plus tard » n'a pas encore
 * masquée (une nouvelle demande la fait donc revenir).
 */
export function notificationTarget(
  pending: readonly PermissionRequest[],
  later: ReadonlySet<string>,
): PermissionRequest | null {
  return pending.find((request) => !later.has(request.requestId)) ?? null;
}

/**
 * Demande à montrer : celle qu'on suivait, sinon (répondue ou résolue ailleurs) celle qui a pris sa
 * place, sinon la dernière. `null` quand plus rien n'attend.
 */
export function resolveFocus(
  pending: readonly PermissionRequest[],
  focus: Focus,
): { request: PermissionRequest; index: number } | null {
  if (pending.length === 0) return null;
  const found = pending.findIndex((request) => request.requestId === focus.id);
  const index = found >= 0 ? found : Math.min(focus.index, pending.length - 1);
  return { request: pending[index]!, index };
}

/** Précédent (-1) ou suivant (+1), sans sortir de la file. */
export function stepFocus(
  pending: readonly PermissionRequest[],
  from: number,
  direction: 1 | -1,
): Focus {
  const index = Math.max(0, Math.min(pending.length - 1, from + direction));
  return { id: pending[index]!.requestId, index };
}

/** Réponse envoyée : le mot n'accompagne qu'un refus, et seulement s'il n'est pas vide. */
export function answerFor(allow: boolean, note: string): { allow: boolean; message?: string } {
  const message = note.trim();
  return allow || message === "" ? { allow } : { allow, message };
}

const SHORT_LIMIT = 80;

/** Détail court d'une ligne, pour la notification. */
export function shortDetail(detail: string): string {
  const line = detail.replace(/\s+/g, " ").trim();
  return line.length <= SHORT_LIMIT ? line : `${line.slice(0, SHORT_LIMIT - 1)}…`;
}
