"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { countWorkingAgents } from "@/features/agent-sessions/domain/live-activity";
import type { MyDayState } from "@/features/my-day/application/my-day-store";
import { composeMyDay } from "@/features/my-day/ui/compose-my-day";
import { browserFetch } from "@/features/organisation/ui/browser-fetch";
import { useOrganisation } from "@/features/organisation/ui/organisation-provider";
import { useLiveWork } from "./live-work-provider";

/** Relit le journal au plus toutes les 5 minutes (passage de minuit, tâches finies depuis un autre onglet). */
const DAY_REFRESH_MS = 5 * 60_000;
/** Délai avant de relire le journal après un changement de tâches : laisse l'écriture du relais aboutir. */
const SETTLE_MS = 800;

/** « Ma journée » pour les écrans : l'heure, les agents au travail et le résumé du jour. */
export interface MyDay {
  readonly now: number;
  /** Agents au travail en ce moment (activité en direct de l'ordinateur relié). */
  readonly working: number;
  readonly state: MyDayState;
  /** Noms des agents, pour le classement. */
  readonly names: Readonly<Record<string, string>>;
}

const MyDayContext = createContext<MyDay | null>(null);

/**
 * Relie l'activité en direct (`agent-sessions`), les tâches et les agents (`organisation`) au résumé
 * de la journée (`my-day`). Doit être placé sous `LiveWorkProvider` et `OrganisationProvider`.
 */
export function MyDayProvider({ children }: { children: ReactNode }) {
  const { activities } = useLiveWork();
  const { tasks, agentsByOffice } = useOrganisation();
  const store = useMemo(() => composeMyDay((url) => browserFetch(url)), []);
  const [state, setState] = useState(() => store.getState());
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => store.subscribe(() => setState(store.getState())), [store]);
  // L'heure avance à la minute ; le résumé est relu toutes les 5 minutes.
  useEffect(() => {
    const clock = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(clock);
  }, []);

  // Tâches dont une session tourne, et changements qui peuvent modifier les chiffres du jour.
  const runningIds = useMemo(
    () => tasks.filter((task) => task.status === "in_progress").map((task) => task.id),
    [tasks],
  );
  const finishedKey = useMemo(
    () =>
      `${runningIds.join(",")}|${tasks.filter((t) => t.status === "review" || t.status === "done").length}`,
    [tasks, runningIds],
  );
  const running = useRef(runningIds);
  useEffect(() => {
    running.current = runningIds;
  }, [runningIds]);
  useEffect(() => {
    const timer = setTimeout(() => void store.refresh(Date.now(), running.current), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [store, finishedKey]);
  useEffect(() => {
    const timer = setInterval(
      () => void store.refresh(Date.now(), running.current),
      DAY_REFRESH_MS,
    );
    return () => clearInterval(timer);
  }, [store]);

  const names = useMemo(
    () =>
      Object.fromEntries(
        Object.values(agentsByOffice).flatMap((agents) =>
          (agents ?? []).map((agent) => [agent.id, agent.name] as const),
        ),
      ),
    [agentsByOffice],
  );
  const value = useMemo<MyDay>(
    () => ({ now, working: countWorkingAgents(activities), state, names }),
    [now, activities, state, names],
  );
  return <MyDayContext value={value}>{children}</MyDayContext>;
}

export function useMyDay(): MyDay {
  const value = useContext(MyDayContext);
  if (!value) throw new Error("useMyDay doit être utilisé sous <MyDayProvider>.");
  return value;
}
