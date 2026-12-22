"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { AgentLiveState } from "../domain/agent-bubble";
import type { FloorPlan } from "../domain/floor-plan";
import { AmbianceLife, NO_CHATS, type AmbianceRuntime, type ChatSpot } from "./ambiance-life";

const BROWSER: AmbianceRuntime = {
  now: () => performance.now(),
  random: () => Math.random(),
  schedule: (delayMs, run) => {
    const timer = setTimeout(run, delayMs);
    return () => clearTimeout(timer);
  },
};

const subscribeVisibility = (onChange: () => void) => {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
};

/**
 * Vie d'ambiance de la scène (#244) : pauses, étirements et discussions des agents libres. Onglet masqué
 * ou réglage désactivé : tout le monde est à son poste et rien n'est programmé.
 */
export function useAmbianceLife({
  plan,
  activities,
  enabled,
}: {
  plan: FloorPlan;
  activities: Readonly<Record<string, AgentLiveState | undefined>>;
  enabled: boolean;
}): { life: AmbianceLife; chats: readonly ChatSpot[] } {
  const [life] = useState(() => new AmbianceLife(BROWSER));
  const visible = useSyncExternalStore(
    subscribeVisibility,
    () => !document.hidden,
    () => false,
  );
  const active = enabled && visible;
  useEffect(() => {
    life.configure({ plan, activities, active });
  }, [life, plan, activities, active]);
  useEffect(() => () => life.dispose(), [life]);
  const subscribe = useCallback((listener: () => void) => life.subscribe(listener), [life]);
  const chats = useSyncExternalStore(
    subscribe,
    () => life.chats,
    () => NO_CHATS,
  );
  return { life, chats };
}
