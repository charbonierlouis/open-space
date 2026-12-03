"use client";

import { useSyncExternalStore } from "react";
import type { CeoDelegation, CeoDelegationState } from "../application/ceo-delegation";

const NONE: CeoDelegationState = { requests: {} };

/** L'état des décisions du CEO, observé depuis React (se met à jour à chaque événement). */
export function useCeoDelegation(delegation: CeoDelegation): CeoDelegationState {
  return useSyncExternalStore(
    (listener) => delegation.subscribe(listener),
    () => delegation.getState(),
    () => NONE,
  );
}
