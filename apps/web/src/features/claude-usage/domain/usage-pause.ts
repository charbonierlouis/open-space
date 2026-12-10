import type { UsageWindowKind } from "@open-space/shared/domain";
import { settleUsage, windowsOf, type UsageState } from "./claude-usage";

/**
 * Remise à zéro inconnue d'une fenêtre atteinte : on ne sait pas quand reprendre, donc on retente
 * après ce délai (plutôt qu'une pause sans fin si le bridge ne donne pas l'échéance).
 */
export const UNKNOWN_RESET_RETRY_MS = 5 * 60_000;

/** Pause de la répartition : plus aucune nouvelle tâche n'est confiée jusqu'à `resumesAt`. */
export interface UsagePause {
  /** Fenêtre dont la limite retient les agents (la plus tardive si deux sont atteintes). */
  readonly window: UsageWindowKind;
  /** Reprise automatique, ms depuis l'epoch. */
  readonly resumesAt: number;
}

/**
 * En pause quand une fenêtre est `limit_reached` et que sa remise à zéro n'est pas passée ; la
 * reprise est automatique à `resumesAt`. Deux fenêtres atteintes : on attend la plus tardive.
 */
export function usagePause(usage: UsageState, now: number): UsagePause | null {
  if (usage.kind !== "available") return null;
  let pause: UsagePause | null = null;
  for (const { kind, window } of windowsOf(settleUsage(usage, now))) {
    if (window.level !== "limit_reached") continue;
    const resumesAt = window.resetsAt ?? usage.observedAt + UNKNOWN_RESET_RETRY_MS;
    if (resumesAt <= now) continue;
    if (pause === null || resumesAt > pause.resumesAt) pause = { window: kind, resumesAt };
  }
  return pause;
}
