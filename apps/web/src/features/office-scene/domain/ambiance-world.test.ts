import { describe, expect, it } from "vitest";
import { ROOM_AMBIANCES, furnitureFootprint, workstationFootprint } from "./ambiance-furniture";
import { MAX_BREAKS_SCENE, maxBreaksInRoom, stepAmbiance } from "./ambiance-schedule";
import { EMPTY_AMBIANCE, type AmbianceState } from "./ambiance-state";
import { buildAmbianceWorld, freeAgentsOf, worldKey } from "./ambiance-world";
import { bodyAt, type BreakPlace } from "./break-trip";
import { DOOR_WIDTH, type Footprint } from "./building-grid";
import { roomFurnitureOf } from "./ceo-office";
import { computeFloorPlan, type FloorPlan, type OfficeRoomInput } from "./floor-plan";
import { BODY_RADIUS, pointAt } from "./walk-route";

const office = (
  id: string,
  x: number,
  y: number,
  seats = 6,
  ambiance: OfficeRoomInput["ambiance"] = "light_wood",
  kind: OfficeRoomInput["kind"] = "standard",
): OfficeRoomInput => ({
  id,
  kind,
  name: id,
  seats,
  slot: { x, y },
  ambiance,
  occupants: Array.from({ length: kind === "ceo" ? 1 : seats }, (_, i) => ({
    id: `${id}${i}`,
    color: "#e11d48",
    ...(kind === "ceo" ? { ceo: true as const } : {}),
  })),
});

/** Postes et meubles d'un plan (hors tapis), en coordonnées de l'étage. */
function obstaclesOf(plan: FloorPlan): Footprint[] {
  return plan.rooms.flatMap((room) => {
    const shift = (area: Footprint): Footprint => ({
      minX: area.minX + room.center.x,
      maxX: area.maxX + room.center.x,
      minZ: area.minZ + room.center.z,
      maxZ: area.maxZ + room.center.z,
    });
    return [
      ...room.workstations.map(workstationFootprint),
      ...roomFurnitureOf(room)
        .filter((item) => item.kind !== "rug")
        .map((item) => shift(furnitureFootprint(item))),
      ...(room.coffeeCorner ? [shift(furnitureFootprint(room.coffeeCorner.counter))] : []),
    ];
  });
}

const contains = (area: Footprint, x: number, z: number, margin: number) =>
  x > area.minX - margin &&
  x < area.maxX + margin &&
  z > area.minZ - margin &&
  z < area.maxZ + margin;

/** Obstacles touchés le long du trajet, hors de son propre poste (et du canapé où il s'assoit). */
function hits(place: BreakPlace, obstacles: Footprint[], ownStation: Footprint): number {
  const { path } = place;
  const end = place.seatY === undefined ? path.length : path.length - 1.2;
  let count = 0;
  for (let s = 0; s <= end; s += 0.05) {
    const { x, z } = pointAt(path, s);
    if (contains(ownStation, x, z, BODY_RADIUS)) continue;
    if (obstacles.some((area) => contains(area, x, z, BODY_RADIUS - 1e-6))) count += 1;
  }
  return count;
}

describe("trajets vers le coin café (#345) : aucun poste ni meuble traversé", () => {
  for (const ambiance of ROOM_AMBIANCES) {
    for (const seats of [3, 4, 5, 6]) {
      it(`${ambiance}, ${seats} postes : chaque agent atteint les deux places`, () => {
        const plan = computeFloorPlan([office("a", 0, 0, seats, ambiance)]);
        const world = buildAmbianceWorld(plan);
        const obstacles = obstaclesOf(plan);
        expect(world.agents).toHaveLength(seats);
        world.agents.forEach(({ id }, index) => {
          const places = world.placesOf(id);
          expect(places.map((place) => place.kind)).toEqual(["coffee", "coffee"]);
          const own = workstationFootprint(plan.rooms[0]!.workstations[index]!);
          for (const place of places) expect(hits(place, obstacles, own)).toBe(0);
        });
      });
    }
  }

  it("l'effectif peut être inférieur aux postes : seuls les agents présents comptent", () => {
    const plan = computeFloorPlan([{ ...office("a", 0, 0, 6), occupants: [] }]);
    expect(buildAmbianceWorld(plan).agents).toEqual([]);
  });

  it("le CEO et le bureau par défaut n'ont pas de pause", () => {
    const world = buildAmbianceWorld(
      computeFloorPlan([office("a", 0, 0, 3), office("ceo", 1, 0, 6, "light_wood", "ceo")]),
    );
    expect(world.agents.map((agent) => agent.roomId)).toEqual(["a", "a", "a"]);
    expect(buildAmbianceWorld(computeFloorPlan([])).agents).toEqual([]);
  });

  it("bureaux élargis par le voisinage du CEO : les trajets tiennent aussi", () => {
    const plan = computeFloorPlan([
      office("ceo", 0, 0, 6, "light_wood", "ceo"),
      office("a", 1, 0, 6, "gaming"),
      office("b", 0, 1, 5, "garden"),
    ]);
    const world = buildAmbianceWorld(plan);
    for (const { id } of world.agents) expect(world.placesOf(id)).toHaveLength(2);
  });
});

describe("salle de pause voisine (#250, critères 4 et 5)", () => {
  const sides = [
    { x: 1, y: 0 },
    { x: -1, y: 0 },
    { x: 0, y: 1 },
    { x: 0, y: -1 },
  ];
  for (const slot of sides) {
    it(`reliée par la porte du côté (${slot.x}, ${slot.y}) : aucun mur ni meuble traversé`, () => {
      const plan = computeFloorPlan([office("a", 0, 0, 6, "garden")], [], { slot });
      const [home, lounge] = [plan.rooms[0]!, plan.rooms[1]!];
      const world = buildAmbianceWorld(plan);
      const obstacles = obstaclesOf(plan);
      world.agents.forEach(({ id }, index) => {
        const places = world.placesOf(id);
        expect(places.map((place) => place.kind)).toEqual([
          ...Array<string>(4).fill("break-room"),
          "coffee",
          "coffee",
        ]);
        const own = workstationFootprint(home.workstations[index]!);
        for (const place of places.slice(0, 4)) {
          expect(place.rooms).toHaveLength(2);
          expect(hits(place, obstacles, own)).toBe(0);
          // Le mur mitoyen n'est franchi que par l'ouverture de la porte.
          const boundary = {
            x: (home.center.x + lounge.center.x) / 2,
            z: (home.center.z + lounge.center.z) / 2,
          };
          let crossed = 0;
          for (let s = 0; s <= place.path.length; s += 0.05) {
            const at = pointAt(place.path, s);
            const across = slot.y === 0 ? at.x - boundary.x : at.z - boundary.z;
            const along = slot.y === 0 ? at.z - boundary.z : at.x - boundary.x;
            if (Math.abs(across) > 0.1) continue;
            crossed += 1;
            expect(Math.abs(along)).toBeLessThanOrEqual(DOOR_WIDTH / 2 - BODY_RADIUS);
          }
          expect(crossed).toBeGreaterThan(0);
        }
      });
    });
  }

  it("non adjacente (diagonale, ou séparée par un bureau) : le coin café, pas de téléportation", () => {
    const plan = computeFloorPlan([office("a", 0, 0, 3), office("b", 1, 0, 3)], [], {
      slot: { x: 1, y: 1 },
    });
    const world = buildAmbianceWorld(plan);
    expect(world.placesOf("a0").every((place) => place.kind === "coffee")).toBe(true);
    expect(world.placesOf("b0").some((place) => place.kind === "break-room")).toBe(true);
  });

  it("salle supprimée : le plan change, les pauses reprennent au coin café", () => {
    const offices = [office("a", 0, 0, 3)];
    const before = computeFloorPlan(offices, [], { slot: { x: 1, y: 0 } });
    const after = computeFloorPlan(offices);
    expect(worldKey(after)).not.toBe(worldKey(before));
    expect(
      buildAmbianceWorld(after)
        .placesOf("a0")
        .map((place) => place.kind),
    ).toEqual(["coffee", "coffee"]);
  });
});

describe("worldKey : quand faut-il rasseoir tout le monde ?", () => {
  const plan = (overrides: Partial<OfficeRoomInput> = {}) =>
    computeFloorPlan([{ ...office("a", 0, 0, 4), ...overrides }]);

  it("un écran partagé, un nom ou une couleur ne changent rien", () => {
    const occupants = office("a", 0, 0, 4).occupants.map((o) => ({
      ...o,
      color: "#000000",
      sharingScreen: true,
    }));
    expect(worldKey(plan({ name: "Autre", occupants }))).toBe(worldKey(plan()));
  });

  it("l'ambiance, les postes ou les agents changent les trajets", () => {
    expect(worldKey(plan({ ambiance: "gaming" }))).not.toBe(worldKey(plan()));
    expect(worldKey(plan({ seats: 6 }))).not.toBe(worldKey(plan()));
    expect(worldKey(plan({ occupants: [{ id: "z", color: "#e11d48" }] }))).not.toBe(
      worldKey(plan()),
    );
  });
});

describe("freeAgentsOf : éligibilité (#246, critère 4)", () => {
  const plan = computeFloorPlan([office("a", 0, 0, 6)]);

  it("libre : aucune activité, ou au repos ; jamais au travail, en attente, terminé ou en échec", () => {
    const free = freeAgentsOf(plan, {
      a0: { activity: "idle" },
      a1: { activity: "thinking" },
      a2: { activity: "waiting_permission" },
      a3: { activity: "done" },
      a4: { activity: "error" },
    });
    expect([...free]).toEqual(["a0", "a5"]);
  });

  it("un agent qui partage son écran garde son indicateur à son poste", () => {
    const sharing = computeFloorPlan([
      {
        ...office("a", 0, 0, 3),
        occupants: [
          { id: "a0", color: "#e11d48", sharingScreen: true },
          { id: "a1", color: "#e11d48" },
        ],
      },
    ]);
    expect([...freeAgentsOf(sharing, {})]).toEqual(["a1"]);
  });

  it.each([
    ["Travaille", { working: true }],
    ["En pause · limite atteinte", { paused: true }],
    ["Travail à relire", { toReview: true }],
  ] as const)("« %s » : jamais libre, même sans activité en direct", (_text, flag) => {
    const free = freeAgentsOf(
      plan,
      { a0: { activity: "idle" } },
      { flags: { a0: flag, a1: flag } },
    );
    expect([...free]).toEqual(["a2", "a3", "a4", "a5"]);
  });

  it("« Ordinateur déconnecté » : personne n'est libre", () => {
    expect(freeAgentsOf(plan, {}, { offline: true }).size).toBe(0);
  });
});

describe("aucun agent n'en traverse un autre (#246, critère 6)", () => {
  /** Générateur déterministe (mulberry32). */
  function seeded(seed: number): () => number {
    let a = seed;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const plan = computeFloorPlan(
    [office("a", 0, 0, 6), office("b", 2, 0, 6, "gaming"), office("c", 1, 1, 5, "carpet")],
    [],
    { slot: { x: 1, y: 0 } },
  );
  const world = buildAmbianceWorld(plan);

  /** Une heure de scène ; `busyRate` : chance qu'un agent reçoive une tâche, par demi-seconde. */
  function closest(seed: number, busyRate: number) {
    const random = seeded(seed);
    const busyUntil = new Map<string, number>();
    let state: AmbianceState = EMPTY_AMBIANCE;
    let min = Infinity;
    let breaks = 0;
    let mostInScene = 0;
    let mostInA = 0;
    for (let now = 0; now < 3_600_000; now += 500) {
      for (const { id } of world.agents) {
        if (random() < busyRate) busyUntil.set(id, now + 5000 + random() * 20_000);
      }
      const free = new Set(
        world.agents.map((agent) => agent.id).filter((id) => (busyUntil.get(id) ?? 0) <= now),
      );
      const before = state.trips;
      state = stepAmbiance(state, { world, free, now, random });
      for (const id of state.trips.keys()) if (!before.has(id)) breaks += 1;
      const counted = [...state.trips.values()].filter((trip) => !trip.recalled);
      mostInScene = Math.max(mostInScene, counted.length);
      mostInA = Math.max(mostInA, counted.filter((t) => t.agentId[0] === "a").length);
      const bodies = [...state.trips.values()].map((t) => bodyAt(t, now)).filter((b) => b.away);
      bodies.forEach((one, i) => {
        for (const other of bodies.slice(i + 1)) {
          min = Math.min(min, Math.hypot(one.x - other.x, one.z - other.z));
        }
      });
    }
    expect(mostInScene).toBeLessThanOrEqual(MAX_BREAKS_SCENE);
    expect(mostInA).toBeLessThanOrEqual(maxBreaksInRoom(6));
    return { min, breaks };
  }

  // Des heures simulées : sous couverture et machine chargée, plus que les 5 s par défaut.
  it("sans interruption : toujours l'écart d'un corps", { timeout: 30_000 }, () => {
    for (const seed of [1, 2, 3]) {
      const { min, breaks } = closest(seed, 0);
      expect(breaks).toBeGreaterThan(20);
      expect(min).toBeGreaterThanOrEqual(2 * BODY_RADIUS - 0.05);
    }
  });

  it("avec des tâches n'importe quand : personne ne se traverse", { timeout: 30_000 }, () => {
    for (const seed of [4, 5, 6, 7]) {
      const { min, breaks } = closest(seed, 0.002);
      expect(breaks).toBeGreaterThan(10);
      expect(min).toBeGreaterThanOrEqual(0.45);
    }
  });
});
