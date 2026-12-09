import { placeCharacters } from "../domain/characters";
import type { FloorPlan } from "../domain/floor-plan";
import {
  buildFloorPrimitives,
  buildFreeCellPrimitives,
  buildWallPrimitives,
} from "./building-primitives";
import { buildCharacterPrimitives } from "./character-primitives";
import { buildCeoDecorPrimitives } from "./ceo-office-primitives";
import { buildFurniturePrimitives } from "./furniture-primitives";
import type { Primitive } from "./primitives";
import { buildWorkstationPrimitives } from "./workstation-primitives";

/**
 * Toutes les pièces de la scène : sols, murs, mobilier, postes, personnages, cellules libres, et l'habillage du bureau du CEO (baies, écran mural). Elles
 * sont ensuite regroupées par forme et matériau (`groupPrimitives`) : un `InstancedMesh` chacun.
 */
export function buildScenePrimitives(
  plan: FloorPlan,
  focusedOfficeId: string | null,
  distributedToday = 0,
): Primitive[] {
  return [
    ...plan.rooms.flatMap((room) => [
      ...buildFloorPrimitives(room, room.officeId !== null && room.officeId === focusedOfficeId),
      ...buildFurniturePrimitives(room),
      ...buildWorkstationPrimitives(room.workstations),
      ...buildCharacterPrimitives(placeCharacters(room.workstations)),
    ]),
    ...buildWallPrimitives(plan),
    ...buildCeoDecorPrimitives(plan, distributedToday),
    ...buildFreeCellPrimitives(plan.freeCells),
  ];
}
