import type { RoutineBlocked } from "../domain/routine";

// Routine dont le workflow est en pause (#233) : l'état « Bloquée », son motif et les deux actions.
// Tout le texte est calculé ici, pour que la fenêtre n'ait plus qu'à l'afficher.

/** Longueur au-delà de laquelle le motif de pause est coupé dans la carte. */
export const REASON_LIMIT = 140;

export const BLOCKED_BADGE = "⏸ Bloquée";
export const BLOCKED_HINT =
  "Les prochaines échéances sont sautées tant que le workflow n'est pas relancé ou arrêté.";
export const RETRY_LABEL = "Relancer l'étape";
export const STOP_LABEL = "Arrêter le workflow";
export const KEEP_LABEL = "Garder en pause";
export const RETRYING_LABEL = "Relance en cours…";
export const RETRYING_ANNOUNCEMENT = "Relance en cours";

const collapse = (text: string): string => text.replace(/\s+/g, " ").trim();

/** Coupe un texte long à la fin d'un mot, avec « … » ; un texte court reste tel quel. */
export function truncateReason(text: string, limit: number = REASON_LIMIT): string {
  const clean = collapse(text);
  if (clean.length <= limit) return clean;
  const cut = clean.slice(0, limit);
  const lastSpace = cut.lastIndexOf(" ");
  // Un seul mot interminable (trace, chemin) : on coupe net plutôt que de tout perdre.
  const kept = lastSpace > limit / 2 ? cut.slice(0, lastSpace) : cut;
  return `${kept.replace(/[\s.,;:!?-]+$/, "")}…`;
}

export interface BlockedView {
  readonly badge: string;
  /** « Étape « Revue de code » en échec. » */
  readonly stepLine: string;
  /** « Motif : « … » » (coupé) ; `null` quand le serveur n'en donne pas. */
  readonly reasonLine: string | null;
  /** Le motif en entier, seulement s'il a été coupé (« Voir tout »). */
  readonly fullReason: string | null;
  readonly hint: string;
  readonly taskId: string;
  readonly stepName: string;
  /** Noms accessibles des boutons : le nom de la routine y figure. */
  readonly labels: { readonly retry: string; readonly stop: string };
}

export function blockedView(blocked: RoutineBlocked | null, title: string): BlockedView | null {
  if (!blocked) return null;
  const message = collapse(blocked.pauseMessage ?? "");
  const short = truncateReason(message);
  return {
    badge: BLOCKED_BADGE,
    stepLine: `Étape « ${blocked.stepName} » en échec.`,
    reasonLine: message === "" ? null : `Motif : « ${short} »`,
    fullReason: message !== "" && short !== message ? message : null,
    hint: BLOCKED_HINT,
    taskId: blocked.taskId,
    stepName: blocked.stepName,
    labels: {
      retry: `${RETRY_LABEL} de « ${title} »`,
      stop: `${STOP_LABEL} de « ${title} »`,
    },
  };
}

/** La boîte de confirmation de « Arrêter » : l'arrêt abandonne l'exécution, il faut l'accord explicite. */
export function stopConfirmation(
  title: string,
  nextRun: string | null,
): { title: string; body: string } {
  const next = nextRun
    ? `La routine repartira normalement à la prochaine échéance : ${nextRun}.`
    : "La routine ne repartira pas d'elle-même : aucune échéance n'est prévue.";
  return {
    title: `Arrêter le workflow « ${title} » ?`,
    body: `L'exécution en cours est abandonnée (les étapes déjà faites restent dans l'historique). ${next}`,
  };
}

export const retrySuccess = (stepName: string): string => `Étape « ${stepName} » relancée.`;
export const stopSuccess = (title: string): string =>
  `Workflow « ${title} » arrêté. La routine repartira à la prochaine échéance.`;
export const retryFailure = (cause: string): string => `La relance n'a pas abouti : ${cause}`;
export const stopFailure = (cause: string): string => `L'arrêt n'a pas abouti : ${cause}`;
