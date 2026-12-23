import type { FloorPlan } from "../domain/floor-plan";
import {
  buildDeskRugPrimitives,
  buildFloorPrimitives,
  buildFreeCellPrimitives,
  buildWallPrimitives,
} from "./building-primitives";
import { buildCeoDecorPrimitives } from "./ceo-office-primitives";
import { buildFurniturePrimitives } from "./furniture-primitives";
import type { Primitive } from "./primitives";
import { buildWorkstationPrimitives } from "./workstation-primitives";

/**
 * Toutes les pièces de la scène : sols, murs, mobilier, postes, cellules libres, et l'habillage du bureau du CEO (baies ; les chiffres de l'écran sont à part). Elles
 * sont ensuite regroupées par forme et matériau (`groupPrimitives`) : un `InstancedMesh` chacun.
 */
export function buildScenePrimitives(plan: FloorPlan, focusedOfficeId: string | null): Primitive[] {
  return [
    ...plan.rooms.flatMap((room) => [
      ...buildFloorPrimitives(room, room.officeId !== null && room.officeId === focusedOfficeId),
      ...buildDeskRugPrimitives(room),
      ...buildFurniturePrimitives(room),
      ...buildWorkstationPrimitives(room.workstations, room.ambiance),
    ]),
    ...buildWallPrimitives(plan),
    ...buildCeoDecorPrimitives(plan),
    ...buildFreeCellPrimitives(plan.freeCells),
  ];
}
