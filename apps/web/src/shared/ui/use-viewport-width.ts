"use client";

import { useSyncExternalStore } from "react";

function subscribe(onChange: () => void): () => void {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
}

/**
 * Largeur courante de la fenêtre (px). Avant l'hydratation, `fallback` : l'appelant ne s'en sert que
 * pour des éléments qui n'existent pas encore au premier rendu (le tiroir est fermé).
 */
export function useViewportWidth(fallback = 1280): number {
  return useSyncExternalStore(
    subscribe,
    () => window.innerWidth,
    () => fallback,
  );
}
