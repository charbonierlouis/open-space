"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { LiveSessions, LiveSessionsState } from "../application/live-sessions";

/**
 * Lit le travail en direct (activité par agent, demandes en attente). Se met à l'écoute du lien
 * tant que le composant est monté, et relit l'état à l'échéance de la demande la plus proche pour
 * que les demandes expirées disparaissent sans attendre un autre événement.
 */
export function useLiveSessions(sessions: LiveSessions): LiveSessionsState {
  const state = useSyncExternalStore(
    (listener) => sessions.subscribe(listener),
    () => sessions.getState(),
    () => sessions.getState(),
  );
  const [, tick] = useState(0);

  useEffect(() => sessions.start(), [sessions]);

  const expiry = state.nextExpiryAt;
  useEffect(() => {
    if (expiry === null) return;
    const timer = setTimeout(() => tick((n) => n + 1), Math.max(0, expiry - Date.now()) + 50);
    return () => clearTimeout(timer);
  }, [expiry]);

  return state;
}
