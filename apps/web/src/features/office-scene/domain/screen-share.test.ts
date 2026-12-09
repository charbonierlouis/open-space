import { describe, expect, it } from "vitest";
import { computeFloorPlan } from "./floor-plan";
import { SCREEN_SHARE_LABEL, screenShareMarkers } from "./screen-share";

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
    const station = plan.rooms[0]!.workstations[1]!;
    expect(markers[0]!.position).toEqual(station.position);
  });

  it("affiche le picto et la phrase « Partage son écran »", () => {
    expect(SCREEN_SHARE_LABEL).toBe("🖥 Partage son écran");
  });

  it("pose l'indicateur au-dessus des murs : la zone cliquable de la pièce ne lui vole pas le clic", () => {
    const plan = computeFloorPlan([
      room("o1", [{ id: "a1", color: "#111111", sharingScreen: true }]),
    ]);
    const [marker] = screenShareMarkers(plan);
    expect(marker!.elevation).toBeGreaterThan(plan.rooms[0]!.room.wallHeight);
  });

  it("n'en met aucun sans partage d'écran", () => {
    expect(screenShareMarkers(computeFloorPlan([room("o1", [{ id: "a1", color: "#1" }])]))).toEqual(
      [],
    );
    expect(screenShareMarkers(computeFloorPlan([]))).toEqual([]);
  });
});
