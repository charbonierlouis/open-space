import { describe, expect, it } from "vitest";
import { computeCameraBounds, fitZoom, minZoomFor } from "./camera-bounds";
import { computeFloorPlan, type OfficeRoomInput } from "./floor-plan";
import { computeFraming, framingAreaKey } from "./floor-framing";

const viewport = { width: 1280, height: 800 };
const input = (id: string, seats: number, x = 0, y = 0): OfficeRoomInput => ({
  id,
  name: id,
  seats,
  slot: { x, y },
  ambiance: "light_wood",
  occupants: [],
});
// Un L : a (0,0), b (1,0), c (1,1).
const plan = computeFloorPlan([input("a", 6, 0, 0), input("b", 4, 1, 0), input("c", 3, 1, 1)]);

describe("computeFraming : vue d'ensemble", () => {
  it("cible le centre de l'étage et borne le pan à son emprise", () => {
    const framing = computeFraming(plan, null, viewport);
    const { footprint } = plan;
    expect(framing.target.x).toBeCloseTo((footprint.minX + footprint.maxX) / 2);
    expect(framing.target.z).toBeCloseTo((footprint.minZ + footprint.maxZ) / 2);
    expect(framing.bounds.pan).toEqual(footprint);
  });

  it("cadre tout l'étage : zoom de fitZoom sur son emprise, minimum dérivé de la fenêtre", () => {
    const framing = computeFraming(plan, null, viewport);
    const region = {
      width: plan.footprint.maxX - plan.footprint.minX,
      depth: plan.footprint.maxZ - plan.footprint.minZ,
      wallHeight: plan.rooms[0]!.room.wallHeight,
    };
    const range = computeCameraBounds(region).zoom;
    expect(framing.zoom).toBeCloseTo(fitZoom(region, viewport, range));
    expect(framing.minZoom).toBeCloseTo(minZoomFor(region, viewport, range));
  });

  it("un seul bureau (ou le repli) : identique à la scène d'un bureau seul", () => {
    for (const single of [computeFloorPlan([]), computeFloorPlan([input("a", 6)])]) {
      const framing = computeFraming(single, null, viewport);
      const { room } = single.rooms[0]!;
      expect(framing.target).toEqual({ x: 0, z: 0 });
      expect(framing.bounds).toEqual(computeCameraBounds(room));
      expect(framing.zoom).toBeCloseTo(fitZoom(room, viewport, framing.bounds.zoom));
    }
  });
});

describe("computeFraming : bureau ciblé", () => {
  it("cible le centre de la pièce et borne le pan à cette pièce", () => {
    const framing = computeFraming(plan, "b", viewport);
    const room = plan.rooms[1]!;
    expect(framing.target).toEqual(room.center);
    expect(framing.bounds.pan).toEqual({
      minX: room.center.x - room.room.width / 2,
      maxX: room.center.x + room.room.width / 2,
      minZ: room.center.z - room.room.depth / 2,
      maxZ: room.center.z + room.room.depth / 2,
    });
  });

  it("zoome davantage que la vue d'ensemble", () => {
    const overview = computeFraming(plan, null, viewport);
    for (const id of ["a", "b", "c"]) {
      expect(computeFraming(plan, id, viewport).zoom).toBeGreaterThan(overview.zoom);
    }
  });

  it("un identifiant inconnu retombe sur la vue d'ensemble", () => {
    expect(computeFraming(plan, "inconnu", viewport)).toEqual(computeFraming(plan, null, viewport));
  });

  it("garde la cible dans les bornes de pan, quelle que soit la pièce", () => {
    for (const id of [null, "a", "b", "c"]) {
      const { target, bounds } = computeFraming(plan, id, viewport);
      expect(target.x).toBeGreaterThanOrEqual(bounds.pan.minX);
      expect(target.x).toBeLessThanOrEqual(bounds.pan.maxX);
      expect(target.z).toBeGreaterThanOrEqual(bounds.pan.minZ);
      expect(target.z).toBeLessThanOrEqual(bounds.pan.maxZ);
    }
  });
});

describe("framingAreaKey (clé de disposition pour décider du recadrage)", () => {
  const rebuilt = (occupantColor?: string) =>
    computeFloorPlan([
      {
        ...input("a", 6, 0, 0),
        occupants: occupantColor ? [{ id: "x", color: occupantColor }] : [],
      },
      input("b", 4, 1, 0),
      input("c", 3, 1, 1),
    ]);

  it("est identique pour un plan reconstruit à contenu égal (nouvelles références)", () => {
    expect(framingAreaKey(rebuilt(), null)).toBe(framingAreaKey(plan, null));
    expect(framingAreaKey(rebuilt(), "b")).toBe(framingAreaKey(plan, "b"));
  });

  it("ne change pas quand seul un agent arrive (la vue de l'utilisateur est conservée)", () => {
    expect(framingAreaKey(rebuilt("#ff0000"), null)).toBe(framingAreaKey(plan, null));
    expect(framingAreaKey(rebuilt("#ff0000"), "a")).toBe(framingAreaKey(plan, "a"));
  });

  it("change avec un bureau ajouté, un bureau redimensionné ou un autre bureau ciblé", () => {
    const more = computeFloorPlan([
      input("a", 6, 0, 0),
      input("b", 4, 1, 0),
      input("c", 3, 1, 1),
      input("d", 6, 2, 0),
    ]);
    expect(framingAreaKey(more, null)).not.toBe(framingAreaKey(plan, null));
    expect(framingAreaKey(plan, "a")).not.toBe(framingAreaKey(plan, "b"));
    expect(framingAreaKey(plan, "a")).not.toBe(framingAreaKey(plan, null));
  });

  it("un identifiant inconnu vaut la vue d'ensemble", () => {
    expect(framingAreaKey(plan, "inconnu")).toBe(framingAreaKey(plan, null));
  });

  it("change quand un emplacement libre agrandit l'emprise affichée", () => {
    const withFree = computeFloorPlan(
      [input("a", 6, 0, 0), input("b", 4, 1, 0), input("c", 3, 1, 1)],
      [{ x: 2, y: 0 }],
    );
    expect(framingAreaKey(withFree, null)).not.toBe(framingAreaKey(plan, null));
  });
});

describe("computeFraming : emprise réelle du bâtiment", () => {
  it("la vue d'ensemble cadre les cellules occupées et les cellules libres affichées", () => {
    const rooms = [input("a", 6, 0, 0), input("b", 4, 1, 0)];
    const alone = computeFraming(computeFloorPlan(rooms), null, viewport);
    const withFree = computeFraming(
      computeFloorPlan(rooms, [
        { x: 2, y: 0 },
        { x: 0, y: -1 },
      ]),
      null,
      viewport,
    );
    expect(withFree.zoom).toBeLessThan(alone.zoom);
    expect(withFree.bounds.pan.maxX - withFree.bounds.pan.minX).toBeGreaterThan(
      alone.bounds.pan.maxX - alone.bounds.pan.minX,
    );
  });

  it("le cadrage d'une pièce est celui de sa cellule, avec ou sans voisines", () => {
    const solo = computeFraming(computeFloorPlan([input("a", 6, 0, 0)]), "a", viewport);
    const crowded = computeFraming(plan, "a", viewport);
    expect(crowded.zoom).toBeCloseTo(solo.zoom);
    expect(crowded.bounds.pan.maxX - crowded.bounds.pan.minX).toBeCloseTo(
      solo.bounds.pan.maxX - solo.bounds.pan.minX,
    );
  });
});
