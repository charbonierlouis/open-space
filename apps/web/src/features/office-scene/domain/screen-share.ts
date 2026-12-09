import { placeCharacters } from "./characters";
import type { FloorPlan } from "./floor-plan";

/** Texte de l'indicateur : le picto et une courte phrase. */
export const SCREEN_SHARE_LABEL = "🖥 Partage son écran";

/** Hauteur de la bulle au-dessus des hanches de l'agent assis : juste au-dessus de sa tête. */
export const SCREEN_SHARE_HEAD_CLEARANCE = 1.3;

/** Indicateur d'écran partagé : posé sur le poste d'un agent qui pilote un navigateur. */
export interface ScreenShareMarker {
  readonly agentId: string;
  /** `null` pour le bureau par défaut (jamais d'occupant en pratique). */
  readonly officeId: string | null;
  /** À l'aplomb de l'agent assis (sa chaise), au sol (plan XZ de l'étage). */
  readonly position: { readonly x: number; readonly z: number };
  /** Hauteur de la bulle, juste au-dessus de la tête de l'agent. */
  readonly elevation: number;
}

/** Les indicateurs à afficher : un par occupant qui partage son écran (`sharingScreen`). */
export function screenShareMarkers(plan: FloorPlan): ScreenShareMarker[] {
  return plan.rooms.flatMap((room) => {
    const sharing = new Set(
      room.workstations.flatMap((station) =>
        station.occupant?.sharingScreen ? [station.occupant.id] : [],
      ),
    );
    return placeCharacters(room.workstations)
      .filter((character) => sharing.has(character.agentId))
      .map((character) => ({
        agentId: character.agentId,
        officeId: room.officeId,
        position: { x: character.pivot.x, z: character.pivot.z },
        elevation: character.pivot.y + SCREEN_SHARE_HEAD_CLEARANCE,
      }));
  });
}
