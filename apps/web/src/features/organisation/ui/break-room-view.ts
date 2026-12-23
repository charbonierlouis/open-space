import type { BreakRoomFailure } from "../application/break-room-from-browser";
import type { BreakRoom } from "../domain/break-room";
import type { Office } from "../domain/office";
import type { PlanRoom } from "./floor-plan-view";
import { NOT_READY_MESSAGE, officeErrorMessage } from "./office-errors-view";

export const BREAK_ROOM_LABEL = "Salle de pause";

/** Les pièces du plan miniature : les bureaux, puis la salle de pause (parquet, comme dans la scène). */
export function floorRooms(offices: readonly Office[], breakRoom: BreakRoom | null): PlanRoom[] {
  return [
    ...offices.map(({ slot, name, ambiance }): PlanRoom => ({ slot, name, ambiance })),
    ...(breakRoom
      ? [{ slot: breakRoom.slot, name: BREAK_ROOM_LABEL, ambiance: "light_wood" } as const]
      : []),
  ];
}

export function breakRoomFailureMessage(failure: BreakRoomFailure): string {
  switch (failure.kind) {
    case "not_ready":
      return NOT_READY_MESSAGE;
    case "unavailable":
      return "Le serveur n'a pas répondu : l'action a peut-être été prise en compte (l'étage a été relu).";
    case "rejected":
      return failure.code === "break_room_exists"
        ? "Une salle de pause existe déjà, sans doute ajoutée depuis un autre onglet. L'étage est à jour."
        : officeErrorMessage(failure.code, failure.message);
  }
}
