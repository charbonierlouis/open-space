import type { FloorPlan } from "./floor-plan";

/** Texte de l'indicateur : le picto et une courte phrase. */
export const SCREEN_SHARE_LABEL = "🖥 Partage son écran";

/**
 * Marge au-dessus des murs. L'indicateur doit dépasser la zone cliquable invisible de la pièce
 * (haute comme ses murs) : sinon le rayon du clic touche d'abord la pièce, qui ouvre le bureau.
 */
const SCREEN_SHARE_CLEARANCE = 0.6;

/** Indicateur d'écran partagé : posé sur le poste d'un agent qui pilote un navigateur. */
export interface ScreenShareMarker {
  readonly agentId: string;
  /** `null` pour le bureau par défaut (jamais d'occupant en pratique). */
  readonly officeId: string | null;
  /** Centre du poste, au sol (plan XZ de l'étage). */
  readonly position: { readonly x: number; readonly z: number };
  /** Hauteur de l'indicateur, au-dessus des murs de la pièce. */
  readonly elevation: number;
}

/** Les indicateurs à afficher : un par occupant qui partage son écran (`sharingScreen`). */
export function screenShareMarkers(plan: FloorPlan): ScreenShareMarker[] {
  return plan.rooms.flatMap((room) =>
    room.workstations.flatMap((station) =>
      station.occupant?.sharingScreen
        ? [
            {
              agentId: station.occupant.id,
              officeId: room.officeId,
              position: station.position,
              elevation: room.room.wallHeight + SCREEN_SHARE_CLEARANCE,
            },
          ]
        : [],
    ),
  );
}
