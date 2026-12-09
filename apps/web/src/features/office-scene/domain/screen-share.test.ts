import { describe, expect, it } from "vitest";
import { placeCharacters } from "./characters";
import { computeFloorPlan } from "./floor-plan";
import {
  SCREEN_SHARE_HEAD_CLEARANCE,
  SCREEN_SHARE_LABEL,
  screenShareMarkers,
} from "./screen-share";

const room = (id: string, occupants: { id: string; color: string; sharingScreen?: boolean }[]) => ({
  id,
  name: id,
  seats: 4,
  slot: { x: 0, y: 0 },
  ambiance: "light_wood" as const,
  occupants,
});

describe("screenShareMarkers", () => {
  it("place un indicateur sur le poste de chaque occupant qui partage son écran", () => {
    const plan = computeFloorPlan([
      room("o1", [
        { id: "a1", color: "#111111" },
        { id: "a2", color: "#222222", sharingScreen: true },
      ]),
    ]);
    const markers = screenShareMarkers(plan);
    expect(markers).toHaveLength(1);
    expect(markers[0]).toMatchObject({ agentId: "a2", officeId: "o1" });
    // Juste au-dessus de la tête de l'agent : à l'aplomb de sa chaise, pas du centre du bureau.
    const character = placeCharacters(plan.rooms[0]!.workstations)[1]!;
    expect(character.agentId).toBe("a2");
    expect(markers[0]!.position.x).toBeCloseTo(character.pivot.x);
    expect(markers[0]!.position.z).toBeCloseTo(character.pivot.z);
  });

  it("affiche le picto et la phrase « Partage son écran »", () => {
    expect(SCREEN_SHARE_LABEL).toBe("🖥 Partage son écran");
  });

  it("pose la bulle juste au-dessus de la tête, bien sous le haut des murs", () => {
    const plan = computeFloorPlan([
      room("o1", [{ id: "a1", color: "#111111", sharingScreen: true }]),
    ]);
    const [marker] = screenShareMarkers(plan);
    const character = placeCharacters(plan.rooms[0]!.workstations)[0]!;
    expect(marker!.elevation).toBeCloseTo(character.pivot.y + SCREEN_SHARE_HEAD_CLEARANCE);
    expect(marker!.elevation).toBeLessThan(plan.rooms[0]!.room.wallHeight);
  });

  it("n'en met aucun sans partage d'écran", () => {
    expect(screenShareMarkers(computeFloorPlan([room("o1", [{ id: "a1", color: "#1" }])]))).toEqual(
      [],
    );
    expect(screenShareMarkers(computeFloorPlan([]))).toEqual([]);
  });
});
