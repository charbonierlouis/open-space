import type { OrganisationStatus } from "@/features/organisation/application/organisation-session";

/** Même rythme que la pastille des messages non lus du CEO. */
export const FLOOR_REFRESH_MS = 60_000;

/** Ce que la relecture utilise de la session de l'Organisation. */
interface RefreshableFloor {
  getState(): { readonly status: OrganisationStatus };
  refresh(): Promise<void>;
}

/** Sous-ensemble de `document` utilisé ici. */
interface PageVisibility {
  readonly visibilityState: string;
  addEventListener(type: "visibilitychange", listener: () => void): void;
  removeEventListener(type: "visibilitychange", listener: () => void): void;
}

/**
 * Relit l'étage à intervalle régulier et au retour sur l'onglet, pour y voir les tâches créées
 * ailleurs (routines, agents, autre onglet, #254). Rien tant que l'onglet est caché, ni hors de
 * l'état « prêt » : une relecture supplanterait le chargement en cours. Renvoie l'arrêt.
 */
export function keepFloorFresh(floor: RefreshableFloor, page: PageVisibility): () => void {
  const refresh = () => {
    if (page.visibilityState === "visible" && floor.getState().status === "ready")
      void floor.refresh();
  };
  const timer = setInterval(refresh, FLOOR_REFRESH_MS);
  page.addEventListener("visibilitychange", refresh);
  return () => {
    clearInterval(timer);
    page.removeEventListener("visibilitychange", refresh);
  };
}
