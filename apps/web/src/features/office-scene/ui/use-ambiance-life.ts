"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { AgentFlags, AgentLiveState } from "../domain/agent-bubble";
import type { ChatSpot } from "../domain/chat-layout";
import type { FloorPlan } from "../domain/floor-plan";
import { AmbianceLife, NO_CHATS, type AmbianceRuntime } from "./ambiance-life";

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
  offline,
  flags,
  enabled,
}: {
  plan: FloorPlan;
  activities: Readonly<Record<string, AgentLiveState | undefined>>;
  offline: boolean;
  flags: Readonly<Record<string, AgentFlags | undefined>>;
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
    life.configure({ plan, activities, status: { offline, flags }, active });
  }, [life, plan, activities, offline, flags, active]);
  useEffect(() => () => life.dispose(), [life]);
  const subscribe = useCallback((listener: () => void) => life.subscribe(listener), [life]);
  const chats = useSyncExternalStore(
    subscribe,
    () => life.chats,
    () => NO_CHATS,
  );
  return { life, chats };
}
