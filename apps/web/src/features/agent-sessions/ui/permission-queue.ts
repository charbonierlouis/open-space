import type { PermissionRequest } from "@/features/agent-sessions/domain/session-events";

/**
 * Demande affichée dans la fenêtre : son identifiant et sa place. `gone` : elle a expiré ou été
 * traitée ailleurs, la fenêtre l'annonce au lieu de montrer la suivante sous le même bouton.
 */
export interface Focus {
  readonly id: string;
  readonly index: number;
  readonly gone?: boolean;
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
 * Recale la demande affichée sur la file : son rang suit les expirations qui la précèdent ; si elle a
 * disparu elle devient `gone` (jamais remplacée d'office). `null` quand plus rien n'attend.
 */
export function syncFocus(pending: readonly PermissionRequest[], focus: Focus): Focus | null {
  if (pending.length === 0) return null;
  const found = pending.findIndex((request) => request.requestId === focus.id);
  if (found >= 0) return { id: focus.id, index: found, gone: false };
  return { id: focus.id, index: Math.min(focus.index, pending.length - 1), gone: true };
}

/** « Demande suivante » après une disparition : celle qui a pris sa place, sinon la dernière. */
export function advanceFromGone(pending: readonly PermissionRequest[], focus: Focus): Focus | null {
  if (pending.length === 0) return null;
  const index = Math.min(focus.index, pending.length - 1);
  return { id: pending[index]!.requestId, index };
}

/** Après une réponse : la demande qui prend la place de celle qu'on vient de traiter, ou `null`. */
export function focusAfterAnswer(
  pending: readonly PermissionRequest[],
  answeredId: string,
  index: number,
): Focus | null {
  return advanceFromGone(
    pending.filter((request) => request.requestId !== answeredId),
    { id: answeredId, index },
  );
}

/** « Plus tard » : ne garde que les identifiants encore dans la file (même ensemble si rien ne change). */
export function pruneLater(
  later: ReadonlySet<string>,
  pending: readonly PermissionRequest[],
): ReadonlySet<string> {
  const ids = new Set(pending.map((request) => request.requestId));
  const kept = [...later].filter((id) => ids.has(id));
  return kept.length === later.size ? later : new Set(kept);
}

export const SEND_FAILED_MESSAGE =
  "Votre ordinateur n'est plus relié : votre réponse n'est pas partie. La demande sera refusée automatiquement.";

/** Texte de la zone d'annonce : l'échec d'envoi d'abord, sinon la notification, sinon rien. */
export function statusMessage(sendFailed: boolean, notification: string | null): string {
  return sendFailed ? SEND_FAILED_MESSAGE : (notification ?? "");
}

export type FocusReturn = "notification" | "pill" | "tasks";

/** Où rendre le focus à la fermeture : le déclencheur, sinon la pastille, sinon le bouton Tâches. */
export function focusReturn(
  trigger: "notification" | "pill" | null,
  available: { notification: boolean; pill: boolean },
): FocusReturn {
  if (trigger !== null && available[trigger]) return trigger;
  return available.pill ? "pill" : "tasks";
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
