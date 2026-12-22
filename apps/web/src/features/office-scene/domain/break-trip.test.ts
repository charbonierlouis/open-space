import { describe, expect, it } from "vitest";
import { SEAT_TOP_Y } from "./characters";
import {
  HURRY_SPEED,
  SEPARATION,
  STANDING_HIP_Y,
  WALK_SPEED,
  bodyAt,
  closestApproach,
  endOf,
  headHome,
  isReturning,
  planTrip,
  progressAt,
  type BreakPlace,
} from "./break-trip";
import { createPath } from "./walk-route";

const place = (overrides: Partial<BreakPlace> = {}): BreakPlace => ({
  id: "a:coffee:0",
  kind: "coffee",
  rooms: ["a"],
  path: createPath([
    { x: 0, z: 0 },
    { x: 8, z: 0 },
  ]),
  seatYaw: 0,
  placeYaw: Math.PI / 2,
  ...overrides,
});
const OUT = 8 / WALK_SPEED;

describe("trajet d'une pause (#345) : assis, marche, sur place, revient, assis", () => {
  const trip = planTrip("ada", place(), { departAt: 1000, stayMs: 20_000 });

  it("aller et retour à la vitesse de marche, la durée sur place exclut le trajet", () => {
    expect(progressAt(trip, 0)).toBe(0);
    expect(progressAt(trip, 1000 + OUT / 2)).toBeCloseTo(4);
    expect(progressAt(trip, 1000 + OUT)).toBeCloseTo(8);
    expect(progressAt(trip, 1000 + OUT + 19_999)).toBeCloseTo(8);
    expect(isReturning(trip, 1000 + OUT + 10_000)).toBe(false);
    expect(isReturning(trip, 1000 + OUT + 20_001)).toBe(true);
    expect(endOf(trip)).toBeCloseTo(1000 + 2 * OUT + 20_000);
    expect(progressAt(trip, endOf(trip) + 1)).toBe(0);
  });

  it("assis à son poste avant et après : hauteur de l'assise, cap du poste, pas debout", () => {
    for (const at of [0, endOf(trip)]) {
      expect(bodyAt(trip, at)).toMatchObject({
        x: 0,
        z: 0,
        y: SEAT_TOP_Y,
        yaw: 0,
        away: false,
        moving: false,
        standing: false,
      });
    }
  });

  it("en marche : debout, tourné dans le sens de la marche, à l'aller comme au retour", () => {
    const out = bodyAt(trip, 1000 + OUT / 2);
    expect(out).toMatchObject({ away: true, moving: true, standing: true, atPlace: false });
    expect(out.y).toBeCloseTo(STANDING_HIP_Y);
    expect(out.yaw).toBeCloseTo(-Math.PI / 2);
    const back = bodyAt(trip, endOf(trip) - OUT / 2);
    expect(back.yaw).toBeCloseTo(Math.PI / 2);
  });

  it("sur place : immobile, tourné vers la machine", () => {
    const there = bodyAt(trip, 1000 + OUT + 5000);
    expect(there).toMatchObject({ x: 8, z: 0, moving: false, atPlace: true, standing: true });
    expect(there.yaw).toBeCloseTo(Math.PI / 2);
  });

  it("sur un canapé (salle de pause) : assis à la hauteur du coussin", () => {
    const sofa = planTrip("ada", place({ seatY: 0.64 }), { departAt: 0, stayMs: 20_000 });
    expect(bodyAt(sofa, OUT + 1000)).toMatchObject({ y: 0.64, standing: false, atPlace: true });
  });
});

describe("interruption : retour immédiat par le même chemin, depuis n'importe quel point", () => {
  const trip = planTrip("ada", place(), { departAt: 0, stayMs: 20_000 });

  it("à tout instant : la position ne saute pas, puis il ne fait que se rapprocher de son poste", () => {
    for (let at = 100; at < endOf(trip); at += 370) {
      const before = progressAt(trip, at);
      const back = headHome(trip, at, HURRY_SPEED)!;
      expect(progressAt(back, at)).toBeCloseTo(before);
      expect(progressAt(back, at + 100)).toBeLessThan(before);
      expect(endOf(back) - at).toBeCloseTo(before / HURRY_SPEED);
      expect(isReturning(back, at + 1)).toBe(true);
    }
  });

  it("pas encore parti : le trajet est annulé", () => {
    const later = planTrip("ada", place(), { departAt: 5000, stayMs: 20_000 });
    expect(headHome(later, 4000, HURRY_SPEED)).toBeNull();
  });
});

describe("closestApproach : deux agents ne se traversent pas", () => {
  it("face à face dans le même couloir : trop près", () => {
    const a = planTrip("ada", place(), { departAt: 0, stayMs: 20_000 });
    const b = planTrip(
      "bob",
      place({
        id: "a:coffee:1",
        path: createPath([
          { x: 8, z: 0 },
          { x: 0, z: 0 },
        ]),
      }),
      { departAt: 0, stayMs: 20_000 },
    );
    expect(closestApproach(a, b, 0)).toBeLessThan(SEPARATION);
  });

  it("dans des pièces différentes, ou encore assis : aucun risque", () => {
    const a = planTrip("ada", place(), { departAt: 0, stayMs: 20_000 });
    const elsewhere = planTrip("bob", place({ rooms: ["b"] }), { departAt: 0, stayMs: 20_000 });
    const later = planTrip("bob", place(), { departAt: 90_000, stayMs: 20_000 });
    expect(closestApproach(a, elsewhere, 0)).toBe(Infinity);
    expect(closestApproach(a, later, 0)).toBe(Infinity);
  });
});
