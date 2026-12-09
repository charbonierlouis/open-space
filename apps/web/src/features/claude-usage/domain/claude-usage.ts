import type { UsageLevel, UsageWindowKind } from "@open-space/shared/domain";
import { USAGE_LEVELS } from "@open-space/shared/domain";

// Contexte « Utilisation de Claude » (#15), côté site : ce que l'abonnement Claude de l'ordinateur
// relié a consommé, par fenêtre de limite. Vocabulaire : « utilisation », « limite » (jamais « tokens »).

/** Utilisation d'une fenêtre (objet-valeur) ; `null` : information absente chez le bridge. */
export interface WindowUsage {
  /** Part de la limite utilisée, entier de 0 à 100 ; `null` : indicateur à trois états (`level`). */
  readonly percent: number | null;
  /** Remise à zéro, ms depuis l'epoch ; `null` : inconnue. */
  readonly resetsAt: number | null;
  /** Le niveau fait foi (décidé par le bridge) ; le pourcentage est indicatif. */
  readonly level: UsageLevel;
}

/**
 * Utilisation de Claude vue du site :
 *  - `available` : abonnement ; `session` / `week` absentes tant que rien n'a été mesuré ;
 *  - `unavailable` : aucune limite d'abonnement ne s'applique (clé d'API…) ;
 *  - `unknown` : rien d'observé (ordinateur non relié, aucune session depuis le démarrage).
 */
export type UsageState =
  | {
      readonly kind: "available";
      readonly observedAt: number;
      readonly session: WindowUsage | null;
      readonly week: WindowUsage | null;
    }
  | { readonly kind: "unavailable" }
  | { readonly kind: "unknown" };

export const UNKNOWN_USAGE: UsageState = { kind: "unknown" };

const WINDOW_KINDS: readonly UsageWindowKind[] = ["session", "week"];

/** Fenêtres présentes d'un état, dans l'ordre session puis semaine. */
export function windowsOf(
  usage: UsageState,
): Array<{ readonly kind: UsageWindowKind; readonly window: WindowUsage }> {
  if (usage.kind !== "available") return [];
  return WINDOW_KINDS.flatMap((kind) => {
    const window = usage[kind];
    return window ? [{ kind, window }] : [];
  });
}

function settleWindow(window: WindowUsage, now: number): WindowUsage {
  if (window.resetsAt === null || window.resetsAt > now) return window;
  // Remise à zéro passée : chaque côté la déduit sans attendre l'observation suivante.
  return { percent: window.percent === null ? null : 0, resetsAt: null, level: "normal" };
}

/**
 * Applique la remise à zéro locale : une fenêtre dont `resetsAt` est passé repart à 0 % (`normal`).
 * Renvoie le même objet quand rien ne change.
 */
export function settleUsage(usage: UsageState, now: number): UsageState {
  if (usage.kind !== "available") return usage;
  const session = usage.session && settleWindow(usage.session, now);
  const week = usage.week && settleWindow(usage.week, now);
  return session === usage.session && week === usage.week ? usage : { ...usage, session, week };
}

const rank = (level: UsageLevel): number => USAGE_LEVELS.indexOf(level);

/** La fenêtre la plus chargée (niveau le plus haut, puis pourcentage le plus haut) ; `null` sans fenêtre. */
export function worstWindow(
  usage: UsageState,
): { readonly kind: UsageWindowKind; readonly window: WindowUsage } | null {
  let worst: ReturnType<typeof windowsOf>[number] | null = null;
  for (const candidate of windowsOf(usage)) {
    if (
      worst === null ||
      rank(candidate.window.level) > rank(worst.window.level) ||
      (rank(candidate.window.level) === rank(worst.window.level) &&
        (candidate.window.percent ?? -1) > (worst.window.percent ?? -1))
    ) {
      worst = candidate;
    }
  }
  return worst;
}

/** Prochaine remise à zéro connue (pour relire l'état à temps) ; `null` sans échéance. */
export function nextResetAt(usage: UsageState): number | null {
  const resets = windowsOf(usage).flatMap(({ window }) =>
    window.resetsAt === null ? [] : [window.resetsAt],
  );
  return resets.length === 0 ? null : Math.min(...resets);
}
