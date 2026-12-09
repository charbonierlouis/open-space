import type { UsageLevel, UsageWindowKind } from "@open-space/shared/domain";
import { settleUsage, windowsOf, type UsageState } from "./claude-usage";

/** Une fenêtre « proche de la limite » (80 %) dont l'alerte n'a pas encore été acquittée. */
export interface AlertWindow {
  readonly kind: UsageWindowKind;
  readonly percent: number | null;
  readonly resetsAt: number | null;
}

export interface UsageAlert {
  readonly windows: readonly AlertWindow[];
}

/** « Compris » : pour chaque fenêtre, le niveau et le cycle (remise à zéro) au moment de l'acquittement. */
export type Dismissals = Partial<
  Record<UsageWindowKind, { readonly level: UsageLevel; readonly resetsAt: number | null }>
>;

/** Même cycle : deux remises à zéro connues et différentes sont deux cycles ; une inconnue ne tranche pas. */
const sameCycle = (a: number | null, b: number | null): boolean =>
  a === null || b === null || a === b;

/**
 * Alerte à 80 % : les fenêtres au niveau `near_limit` non acquittées. À la limite atteinte, c'est la
 * pause qui prend le relais (pas d'alerte). Un acquittement ne vaut que pour le même niveau et le
 * même cycle : la remise à zéro de la fenêtre, ou un niveau qui change, rouvre l'alerte.
 */
export function pendingAlert(
  usage: UsageState,
  dismissals: Dismissals,
  now: number,
): UsageAlert | null {
  const windows = windowsOf(settleUsage(usage, now)).flatMap(({ kind, window }) => {
    if (window.level !== "near_limit") return [];
    const seen = dismissals[kind];
    if (seen && seen.level === window.level && sameCycle(seen.resetsAt, window.resetsAt)) return [];
    return [{ kind, percent: window.percent, resetsAt: window.resetsAt }];
  });
  return windows.length === 0 ? null : { windows };
}

/** « Compris » : retient les fenêtres actuellement en alerte. */
export function dismissAlert(dismissals: Dismissals, usage: UsageState, now: number): Dismissals {
  const next: Dismissals = { ...dismissals };
  for (const { kind, window } of windowsOf(settleUsage(usage, now))) {
    if (window.level === "near_limit") {
      next[kind] = { level: window.level, resetsAt: window.resetsAt };
    }
  }
  return next;
}

/**
 * Oublie les acquittements périmés (fenêtre disparue ou remise à zéro, niveau différent, autre
 * cycle). Renvoie le même objet quand rien ne change.
 */
export function forgetStaleDismissals(
  dismissals: Dismissals,
  usage: UsageState,
  now: number,
): Dismissals {
  const current = new Map(windowsOf(settleUsage(usage, now)).map((w) => [w.kind, w.window]));
  const kept: Dismissals = {};
  let changed = false;
  for (const kind of Object.keys(dismissals) as UsageWindowKind[]) {
    const seen = dismissals[kind];
    const window = current.get(kind);
    if (
      seen &&
      window &&
      window.level === seen.level &&
      sameCycle(seen.resetsAt, window.resetsAt)
    ) {
      kept[kind] = seen;
    } else {
      changed = true;
    }
  }
  return changed ? kept : dismissals;
}
