import type { OpenOfficeFailure } from "../application/open-office-from-browser";

/** Message affiché quand les données ne sont pas prêtes (aucun appel n'a été fait). */
export const NOT_READY_MESSAGE = "Données indisponibles : réessayez quand la liste est chargée.";

/**
 * Erreurs de l'API en français clair : pas de code technique, une phrase qui dit quoi faire. Les
 * codes non listés gardent le message de l'API (déjà en français, sans écho de valeur).
 */
const MESSAGES: Readonly<Record<string, string>> = {
  slot_taken:
    "Cet emplacement vient d'être pris, sans doute depuis un autre onglet. Le plan est à jour et l'emplacement libre le plus proche est choisi : validez à nouveau.",
  slot_not_adjacent:
    "Cet emplacement n'est plus relié à l'étage : une pièce doit toucher une pièce existante. Le plan est à jour et l'emplacement libre le plus proche est choisi : validez à nouveau.",
  floor_full: "L'étage est plein : plus aucun emplacement libre pour une nouvelle pièce.",
  office_not_empty:
    "Ce bureau n'est pas vide : renvoyez ses agents et terminez ses tâches avant de le fermer.",
  not_found: "Ce bureau n'existe plus (fermé depuis un autre onglet). La liste est à jour.",
  seats_below_headcount: "Le bureau compte plus d'agents que de postes demandés.",
  task_in_progress:
    "Le projet ne peut pas changer tant qu'une tâche du bureau est en cours ou affectée à un agent.",
};

export function officeErrorMessage(code: string, fallback: string): string {
  return MESSAGES[code] ?? fallback;
}

/**
 * Où afficher l'échec d'une action sur un bureau : dans la carte tant qu'elle existe ; si elle a disparu
 * (la relecture a retiré le bureau, fermé depuis un autre onglet), dans la fenêtre, qui survit à la
 * carte, et le focus est à rendre (`vanished`).
 */
export function routeActionFailure({
  cardMounted,
  message,
}: {
  cardMounted: boolean;
  message: string;
}): { inCard: string | null; inWindow: string | null; vanished: boolean } {
  return cardMounted
    ? { inCard: message, inWindow: null, vanished: false }
    : { inCard: null, inWindow: message, vanished: true };
}

/** Message affiché sous la carte d'un bureau après l'échec d'une action (renommer, ambiance, fermer). */
export function describeActionFailure(failure: OpenOfficeFailure): string {
  switch (failure.kind) {
    case "invalid":
      return Object.values(failure.errors).join(" ");
    case "rejected":
      return officeErrorMessage(failure.code, failure.message);
    case "unavailable":
      return "Le serveur n'a pas répondu : l'action a peut-être été prise en compte (la liste a été relue).";
    case "not_ready":
      return NOT_READY_MESSAGE;
  }
}
