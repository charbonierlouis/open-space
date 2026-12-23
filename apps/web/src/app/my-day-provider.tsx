"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { countWorkingAgents } from "@/features/agent-sessions/domain/live-activity";
import type { MyDayState } from "@/features/my-day/application/my-day-store";
import { composeMyDay } from "@/features/my-day/ui/compose-my-day";
import { browserFetch } from "@/features/organisation/ui/browser-fetch";
import { useCompany } from "@/features/organisation/ui/company-provider";
import { isWorkedOn } from "@/features/organisation/domain/task";
import { useOrganisation } from "@/features/organisation/ui/organisation-provider";
import { useLiveWork } from "./live-work-provider";

/** Relit le journal au plus toutes les 5 minutes (passage de minuit, tâches finies depuis un autre onglet). */
const DAY_REFRESH_MS = 5 * 60_000;
/** Délai avant de relire le journal après un changement de tâches : laisse l'écriture du relais aboutir. */
const SETTLE_MS = 800;

/**
 * « Ma journée » pour les écrans : les agents au travail et le résumé du jour. L'heure n'en fait pas
 * partie : elle avance toutes les 30 s dans un contexte à part (`useDayClock`), pour que les écrans
 * qui n'en ont pas besoin (l'étage, le tiroir) ne se redessinent pas à chaque minute.
 */
export interface MyDay {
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
  // Autre entreprise : le résumé et le journal lus ne sont plus les siens, on repart de zéro.
  const { state: company } = useCompany();
  const companyId = company.status === "ready" ? company.company.id : null;
  return <MyDayScope key={companyId}>{children}</MyDayScope>;
}

function MyDayScope({ children }: { children: ReactNode }) {
  const { activities } = useLiveWork();
  const { tasks, agentsByOffice } = useOrganisation();
  const store = useMemo(() => composeMyDay((url) => browserFetch(url)), []);
  const [state, setState] = useState(() => store.getState());

  useEffect(() => store.subscribe(() => setState(store.getState())), [store]);
  // Le résumé est relu toutes les 5 minutes (l'heure, elle, vit dans `useDayClock`).

  // Tâches dont une session tourne, et changements qui peuvent modifier les chiffres du jour.
  const runningIds = useMemo(() => tasks.filter(isWorkedOn).map((task) => task.id), [tasks]);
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
  const working = countWorkingAgents(activities);
  const value = useMemo<MyDay>(() => ({ working, state, names }), [working, state, names]);
  return <MyDayContext value={value}>{children}</MyDayContext>;
}

export function useMyDay(): MyDay {
  const value = useContext(MyDayContext);
  if (!value) throw new Error("useMyDay doit être utilisé sous <MyDayProvider>.");
  return value;
}

const subscribeClock = (listener: () => void) => {
  const timer = setInterval(listener, 1_000);
  return () => clearInterval(timer);
};

/**
 * L'heure courante (ms), arrondie au pas `stepMs` (par défaut la minute) : le composant ne se
 * redessine que quand l'arrondi change, donc pas à chaque seconde, et l'étage (pas de 5 minutes)
 * ne suit pas l'horloge de la barre du haut. À ne lire que là où l'heure s'affiche.
 */
export function useDayClock(stepMs = 60_000): number {
  return useSyncExternalStore(
    subscribeClock,
    () => Math.floor(Date.now() / stepMs) * stepMs,
    () => 0,
  );
}
