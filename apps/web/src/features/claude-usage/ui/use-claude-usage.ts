"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { ClaudeUsageState, ClaudeUsageStore } from "../application/claude-usage-store";

/**
 * Lit l'utilisation de Claude. Écoute le lien tant que le composant est monté, et relit l'état à la
 * prochaine remise à zéro : la jauge, l'alerte et la pause évoluent sans attendre un événement.
 */
export function useClaudeUsage(store: ClaudeUsageStore): ClaudeUsageState {
  const state = useSyncExternalStore(
    (listener) => store.subscribe(listener),
    () => store.getState(),
    () => store.getState(),
  );
  useEffect(() => store.start(), [store]);
  const next = state.nextChangeAt;
  useEffect(() => {
    if (next === null) return;
    // setTimeout plafonne à ~24,8 jours : bien au-delà de l'horizon d'une remise à zéro (8 jours).
    const timer = setTimeout(() => store.refresh(), Math.max(0, next - Date.now()) + 50);
    return () => clearTimeout(timer);
  }, [next, store]);
  return state;
}
