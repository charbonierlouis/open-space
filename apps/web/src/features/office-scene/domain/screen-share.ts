import type { FloorPlan } from "./floor-plan";

/** Indicateur d'écran partagé : posé sur le poste d'un agent qui pilote un navigateur. */
export interface ScreenShareMarker {
  readonly agentId: string;
  /** `null` pour le bureau par défaut (jamais d'occupant en pratique). */
  readonly officeId: string | null;
  /** Centre du poste, au sol (plan XZ de l'étage). */
  readonly position: { readonly x: number; readonly z: number };
}

/** Les indicateurs à afficher : un par occupant qui partage son écran (`sharingScreen`). */
export function screenShareMarkers(plan: FloorPlan): ScreenShareMarker[] {
  return plan.rooms.flatMap((room) =>
    room.workstations.flatMap((station) =>
      station.occupant?.sharingScreen
        ? [{ agentId: station.occupant.id, officeId: room.officeId, position: station.position }]
        : [],
    ),
  );
}
