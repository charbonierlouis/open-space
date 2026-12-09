/**
 * Shared kernel — contexte « Utilisation de Claude » (#15) : utilisation de l'abonnement Claude de
 * l'ordinateur relié, par fenêtre de limite, comme la commande `/usage`. Vocabulaire : « utilisation »,
 * « limite », jamais « tokens » ni budget en euros. Le bridge l'observe (événements du SDK) et la
 * pousse au site (`claude.usage`) ; le site l'affiche (jauge, « Ma journée », alerte) et en tire sa
 * politique de pause (voir docs/architecture.md, « Utilisation de Claude (#15) »).
 */

/**
 * Fenêtre de limite de l'abonnement :
 *  - `session` : fenêtre glissante de 5 heures (`five_hour` du SDK) ;
 *  - `week` : fenêtre de 7 jours. Son niveau est le plus élevé des limites hebdomadaires (globale
 *    `seven_day` et par modèle `seven_day_opus`, `seven_day_sonnet`, `seven_day_overage_included`) ;
 *    son pourcentage est celui de la limite globale.
 */
export type UsageWindowKind = "session" | "week";

/** Liste exhaustive des fenêtres, vérifiée à la compilation. */
const USAGE_WINDOW_KIND_RECORD: Record<UsageWindowKind, true> = { session: true, week: true };
export const USAGE_WINDOW_KINDS = Object.keys(
  USAGE_WINDOW_KIND_RECORD,
) as readonly UsageWindowKind[];

/**
 * Niveau d'utilisation d'une fenêtre, décidé par le bridge (seul à voir le statut brut du SDK) :
 *  - `limit_reached` : le serveur refuse (statut `rejected`) ou `percent ≥ USAGE_LIMIT_PERCENT` ;
 *  - `near_limit` : `percent ≥ USAGE_WARNING_PERCENT` ; pourcentage inconnu : statut
 *    `allowed_warning` du serveur ;
 *  - `normal` : sinon.
 * Pourcentage connu : seuls `percent` et le refus du serveur comptent (le seuil d'avertissement du
 * serveur peut différer de 80 %). Le niveau fait foi ; le pourcentage est indicatif.
 */
export type UsageLevel = "normal" | "near_limit" | "limit_reached";

/** Liste exhaustive des niveaux, du plus bas au plus haut, vérifiée à la compilation. */
const USAGE_LEVEL_RECORD: Record<UsageLevel, true> = {
  normal: true,
  near_limit: true,
  limit_reached: true,
};
export const USAGE_LEVELS = Object.keys(USAGE_LEVEL_RECORD) as readonly UsageLevel[];

/** Seuil de l'alerte (« proche de la limite ») : bandeau « Voir le détail » / « Compris ». */
export const USAGE_WARNING_PERCENT = 80;

/** Seuil de la limite atteinte : plus aucune nouvelle tâche n'est confiée jusqu'à la remise à zéro. */
export const USAGE_LIMIT_PERCENT = 100;

/**
 * Horizon maximal d'une remise à zéro après l'observation (7 jours et une marge d'un jour) : un
 * `resetsAt` au-delà de `observedAt + MAX_USAGE_RESET_HORIZON_MS` est invalide (fenêtre ignorée).
 */
export const MAX_USAGE_RESET_HORIZON_MS = 8 * 24 * 60 * 60_000;

/**
 * Utilisation d'une fenêtre (objet-valeur).
 *  - `percent` : part de la limite utilisée, entier de 0 à 100 (`floor(utilization × 100)` borné :
 *    le SDK donne une fraction, qui peut dépasser 1). Absent : le SDK n'a donné qu'un état ; la jauge
 *    devient un indicateur à trois états (`level`).
 *  - `resetsAt` : remise à zéro, ms depuis l'epoch (horloge du bridge, la machine du navigateur),
 *    entier, au plus `observedAt + MAX_USAGE_RESET_HORIZON_MS`. Absent : inconnue.
 *  - `level` : voir `UsageLevel`.
 * Une fenêtre dont `resetsAt` est passé est remise à zéro (`percent` 0, `normal`) par chaque côté,
 * sans attendre l'observation suivante.
 */
export interface UsageWindow {
  percent?: number;
  resetsAt?: number;
  level: UsageLevel;
}

/**
 * Utilisation de Claude sur l'ordinateur relié (#15), dans `claude.usage` :
 *  - `available` : abonnement Claude (Pro, Max, Team, Enterprise) ; `observedAt` : ms depuis l'epoch
 *    (horloge du bridge) de l'observation ; `session` / `week` absentes tant que le SDK ne les a pas
 *    données ;
 *  - `unavailable` : aucune limite d'abonnement ne s'applique (clé d'API, Bedrock, Vertex) ; la
 *    jauge est masquée. La méthode d'identification elle-même ne quitte pas le bridge ;
 *  - `unknown` : rien d'observé encore (aucune session depuis le démarrage du bridge, échec).
 */
export type ClaudeUsage =
  | { status: "available"; observedAt: number; session?: UsageWindow; week?: UsageWindow }
  | { status: "unavailable" }
  | { status: "unknown" };
