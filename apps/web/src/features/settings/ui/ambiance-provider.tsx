"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  AmbianceSetting,
  INITIAL_AMBIANCE_STATE,
  type AmbianceSettingState,
  type SystemMotion,
} from "../application/ambiance-setting";
import { LocalAmbiancePreference } from "../infrastructure/local-ambiance-preference";

const SettingContext = createContext<AmbianceSetting | null>(null);

/** Partage le réglage « Animations d'ambiance » entre la fenêtre Réglages et la scène (sans rechargement). */
export function AmbianceProvider({
  system,
  children,
}: {
  system: SystemMotion;
  children: ReactNode;
}) {
  const [setting] = useState(() => new AmbianceSetting(new LocalAmbiancePreference(), system));
  // Lu après l'hydratation : le rendu serveur ne connaît ni le navigateur ni le système.
  useEffect(() => setting.start(), [setting]);
  return <SettingContext value={setting}>{children}</SettingContext>;
}

export function useAmbianceSetting(): AmbianceSettingState & {
  choose: (enabled: boolean) => void;
} {
  const setting = useContext(SettingContext);
  if (!setting) throw new Error("useAmbianceSetting doit être utilisé sous <AmbianceProvider>.");
  const subscribe = useCallback((listener: () => void) => setting.subscribe(listener), [setting]);
  const state = useSyncExternalStore(
    subscribe,
    () => setting.getState(),
    () => INITIAL_AMBIANCE_STATE,
  );
  const choose = useCallback((enabled: boolean) => setting.choose(enabled), [setting]);
  return { ...state, choose };
}
