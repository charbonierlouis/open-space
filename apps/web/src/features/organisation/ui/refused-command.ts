import { truncateReason } from "./routine-blocked-view";

/** En-tête technique que le bridge met devant son motif : il ne dit rien à l'utilisateur. */
const TECHNICAL_PREFIX = /^\s*commande invalide\s*:\s*(?:task\.assign\s*:\s*)?/;

/**
 * Commande refusée par l'ordinateur (#466), pour une tâche comme pour une étape de workflow. Le motif
 * vient de l'ordinateur : affiché en texte brut (jamais en HTML), coupé.
 */
export function refusedCommandText(message: string): string {
  const reason = truncateReason(message.replace(TECHNICAL_PREFIX, ""));
  if (!reason) return "L'ordinateur a refusé cette tâche.";
  const end = reason.endsWith("…") ? "" : ".";
  return `L'ordinateur a refusé cette tâche : ${reason.replace(/\.$/, "")}${end}`;
}
