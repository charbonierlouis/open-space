import { describe, expect, it } from "vitest";
import {
  BREAK_DURATION_MS,
  BREAK_INTERVAL_MS,
  MAX_BREAKS_SCENE,
  MIN_FREE_BEFORE_BREAK_MS,
  STRETCH_DURATION_MS,
  STRETCH_INTERVAL_MS,
  maxBreaksInRoom,
  stepAmbiance,
  type AmbianceWorld,
} from "./ambiance-schedule";
import {
  EMPTY_AMBIANCE,
  ambientPoseOf,
  chattingPairs,
  isAmbianceMoving,
  nextAmbianceEventAt,
  suspendAmbiance,
  type AmbianceState,
} from "./ambiance-state";
import { bodyAt, endOf, progressAt, type BreakPlace, type Trip } from "./break-trip";
import { createPath } from "./walk-route";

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

/** Pièces dont chaque agent a son propre couloir : les croisements sont testés à part. */
function worldOf(
  rooms: Record<string, { agents: number; seats: number; places?: number }>,
): AmbianceWorld {
  const agents = Object.entries(rooms).flatMap(([roomId, room]) =>
    Array.from({ length: room.agents }, (_, i) => ({ id: `${roomId}${i}`, roomId })),
  );
  return {
    agents,
    seatsOf: (roomId) => rooms[roomId]!.seats,
    placesOf: (agentId) => {
      const { roomId } = agents.find((agent) => agent.id === agentId)!;
      const row = Number(agentId.slice(1));
      return Array.from({ length: rooms[roomId]!.places ?? 2 }, (_, i): BreakPlace => ({
        id: `${roomId}:coffee:${i}`,
        kind: "coffee",
        rooms: [roomId],
        path: createPath([
          { x: 0, z: 2 * row },
          { x: 8 + 2 * i, z: 2 * row },
        ]),
        seatYaw: 0,
        placeYaw: 0,
      }));
    },
  };
}

const everyone = (world: AmbianceWorld) => new Set(world.agents.map((agent) => agent.id));

interface Departure {
  id: string;
  at: number;
  trip: Trip;
}

/** Horloge simulée : avance d'événement en événement (au plus 1 s), et observe chaque instant. */
function simulate(
  world: AmbianceWorld,
  options: {
    until: number;
    seed?: number;
    free?: (now: number) => ReadonlySet<string>;
    each?: (state: AmbianceState, now: number) => void;
    random?: () => number;
  },
) {
  const random = options.random ?? seeded(options.seed ?? 1);
  const departures: Departure[] = [];
  const stretches: { id: string; at: number; until: number }[] = [];
  let state = EMPTY_AMBIANCE;
  for (let now = 0; now <= options.until; now += 500) {
    const before = state;
    state = stepAmbiance(state, {
      world,
      free: options.free?.(now) ?? everyone(world),
      now,
      random,
    });
    for (const [id, trip] of state.trips) {
      if (!before.trips.has(id)) departures.push({ id, at: now, trip });
    }
    for (const [id, until] of state.stretches) {
      if (!before.stretches.has(id)) stretches.push({ id, at: now, until });
    }
    options.each?.(state, now);
  }
  return { state, departures, stretches };
}

const HOUR = 3_600_000;

describe("fréquence et durée des pauses (#247, critères 1, 2 et 5)", () => {
  it("un agent libre en continu : 20 s d'attente au moins, puis une pause toutes les 2 à 4 min", () => {
    const { departures } = simulate(worldOf({ a: { agents: 1, seats: 3 } }), { until: 2 * HOUR });
    expect(departures.length).toBeGreaterThan(20);
    expect(departures[0]!.at).toBeGreaterThanOrEqual(MIN_FREE_BEFORE_BREAK_MS);
    const gaps = departures.slice(1).map((d, i) => d.at - endOf(departures[i]!.trip));
    for (const gap of gaps) {
      expect(gap).toBeGreaterThanOrEqual(BREAK_INTERVAL_MS[0] - 1000);
      // Un étirement en cours retarde le départ de quelques secondes au plus.
      expect(gap).toBeLessThanOrEqual(BREAK_INTERVAL_MS[1] + 11_000);
    }
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeGreaterThan(30_000);
  });

  it("15 à 30 s sur place, trajet exclu", () => {
    const { departures } = simulate(worldOf({ a: { agents: 1, seats: 3 } }), { until: 2 * HOUR });
    for (const { trip } of departures) {
      const [, arrived, left] = trip.keys;
      const stay = left!.t - arrived!.t;
      expect(stay).toBeGreaterThanOrEqual(BREAK_DURATION_MS[0]);
      expect(stay).toBeLessThanOrEqual(BREAK_DURATION_MS[1]);
    }
  });

  it("au chargement de la page, les départs sont décalés", () => {
    const world = worldOf(
      Object.fromEntries("abcd".split("").map((id) => [id, { agents: 1, seats: 3 }])),
    );
    const { departures } = simulate(world, { until: 10 * 60_000 });
    const firsts = world.agents.map(({ id }) => departures.find((d) => d.id === id)!.at);
    expect(new Set(firsts).size).toBe(firsts.length);
    expect(Math.max(...firsts) - Math.min(...firsts)).toBeGreaterThan(10_000);
  });

  it("une tâche courte entre deux pauses ne rapproche pas la suivante", () => {
    const world = worldOf({ a: { agents: 1, seats: 3 } });
    // Occupé 5 s toutes les 60 s.
    const { departures } = simulate(world, {
      until: 2 * HOUR,
      free: (now) => (now % 60_000 < 5000 ? new Set() : everyone(world)),
    });
    departures.slice(1).forEach((d, i) => {
      expect(d.at - departures[i]!.at).toBeGreaterThanOrEqual(BREAK_INTERVAL_MS[0]);
    });
  });
});

describe("plafonds (#247, critères 3, 4 et 6)", () => {
  it("1 agent par tranche de 3 postes", () => {
    expect([3, 4, 5, 6].map(maxBreaksInRoom)).toEqual([1, 2, 2, 2]);
    expect([0, 1, 2].map(maxBreaksInRoom)).toEqual([0, 1, 1]);
  });

  it("jamais dépassés, par pièce et dans toute la scène, sur deux heures", () => {
    const world = worldOf({
      a: { agents: 3, seats: 3 },
      b: { agents: 6, seats: 6 },
      c: { agents: 6, seats: 6 },
      d: { agents: 4, seats: 4 },
    });
    let mostInScene = 0;
    const mostIn: Record<string, number> = {};
    simulate(world, {
      until: 2 * HOUR,
      each: ({ trips }) => {
        const inRoom = (roomId: string) => [...trips.keys()].filter((id) => id[0] === roomId);
        mostInScene = Math.max(mostInScene, trips.size);
        for (const roomId of ["a", "b", "c", "d"]) {
          mostIn[roomId] = Math.max(mostIn[roomId] ?? 0, inRoom(roomId).length);
        }
      },
    });
    expect(mostInScene).toBe(MAX_BREAKS_SCENE);
    expect(mostIn.a).toBe(1);
    expect(mostIn.b).toBe(2);
    expect(mostIn.c).toBeLessThanOrEqual(2);
    expect(mostIn.d).toBeLessThanOrEqual(2);
  });

  it("un agent qui devient occupé libère sa place tout de suite, même encore en chemin", () => {
    const world = worldOf({ a: { agents: 2, seats: 3 } });
    let state = EMPTY_AMBIANCE;
    const random = () => 0;
    const step = (now: number, free: ReadonlySet<string>) =>
      (state = stepAmbiance(state, { world, free, now, random }));
    step(0, everyone(world));
    step(20_000, everyone(world));
    expect([...state.trips.keys()]).toEqual(["a0"]);
    step(24_000, everyone(world));
    step(24_500, new Set(["a1"]));
    step(26_000, new Set(["a1"]));
    expect(state.trips.has("a0")).toBe(true);
    expect(state.trips.has("a1")).toBe(true);
  });
});

describe("éligibilité et interruption (#246, critères 3 et 4)", () => {
  const world = worldOf({ a: { agents: 1, seats: 3 } });

  it("un agent qui n'est pas libre ne part jamais et ne s'étire jamais", () => {
    const { departures, stretches } = simulate(world, { until: HOUR, free: () => new Set() });
    expect(departures).toEqual([]);
    expect(stretches).toEqual([]);
  });

  it("libre depuis moins de 20 s à chaque fois : il reste assis", () => {
    const { departures } = simulate(world, {
      until: HOUR,
      free: (now) => (now % 20_000 < 1000 ? new Set() : everyone(world)),
    });
    expect(departures).toEqual([]);
  });

  it("une tâche arrive : dans le même calcul, il fait demi-tour et presse le pas", () => {
    const { departures } = simulate(world, { until: HOUR });
    const { trip } = departures[0]!;
    for (const at of [trip.keys[0]!.t + 1500, trip.keys[1]!.t + 4000]) {
      let state: AmbianceState = { ...EMPTY_AMBIANCE, trips: new Map([["a0", trip]]) };
      state = stepAmbiance(state, { world, free: new Set(), now: at, random: () => 0.5 });
      const back = state.trips.get("a0")!;
      expect(progressAt(back, at + 200)).toBeLessThan(progressAt(trip, at));
      expect(endOf(back)).toBeLessThan(endOf(trip));
      state = stepAmbiance(state, {
        world,
        free: new Set(),
        now: endOf(back) + 1,
        random: () => 0.5,
      });
      expect(state.trips.size).toBe(0);
    }
  });
});

describe("étirement (#248)", () => {
  const world = worldOf({ a: { agents: 3, seats: 3, places: 0 } });

  it("3 à 5 s, au plus toutes les 60 à 120 s par agent, jamais pendant une pause", () => {
    const { stretches } = simulate(world, { until: 2 * HOUR });
    expect(stretches.length).toBeGreaterThan(100);
    for (const { id } of world.agents) {
      const mine = stretches.filter((s) => s.id === id);
      expect(mine[0]!.at).toBeGreaterThanOrEqual(MIN_FREE_BEFORE_BREAK_MS);
      mine.forEach(({ at, until }, i) => {
        expect(until - at).toBeGreaterThanOrEqual(STRETCH_DURATION_MS[0]);
        expect(until - at).toBeLessThanOrEqual(STRETCH_DURATION_MS[1]);
        const next = mine[i + 1];
        if (next) expect(next.at - until).toBeGreaterThanOrEqual(STRETCH_INTERVAL_MS[0] - 500);
      });
    }
    const together = worldOf({ a: { agents: 1, seats: 3 } });
    simulate(together, {
      until: 2 * HOUR,
      each: (state) => {
        for (const id of state.stretches.keys()) expect(state.trips.has(id)).toBe(false);
      },
    });
  });

  it("une tâche pendant l'étirement l'arrête dans le même calcul", () => {
    const { stretches } = simulate(world, { until: HOUR });
    const { id, at, until } = stretches[0]!;
    const state = stepAmbiance(
      { ...EMPTY_AMBIANCE, stretches: new Map([[id, until]]) },
      { world, free: new Set(), now: at + 500, random: () => 0.5 },
    );
    expect(state.stretches.size).toBe(0);
    expect(ambientPoseOf(state, id, at + 500)).toBeNull();
  });
});

describe("discussion à deux (#249)", () => {
  /** Aléa nul : la première occasion est une discussion. */
  const start = (rooms: Parameters<typeof worldOf>[0]) => {
    const world = worldOf(rooms);
    let state = EMPTY_AMBIANCE;
    const step = (now: number, free: ReadonlySet<string> = everyone(world)) =>
      (state = stepAmbiance(state, { world, free, now, random: () => 0 }));
    step(0);
    step(20_000);
    return { step, world, state: () => state };
  };

  it("deux agents libres d'une même pièce se retrouvent, face à face, 15 à 30 s", () => {
    const { state } = start({ a: { agents: 2, seats: 4 } });
    const trips = [...state().trips.values()];
    expect(trips.map((trip) => trip.kind)).toEqual(["chat", "chat"]);
    expect(new Set(trips.map((trip) => trip.place.id)).size).toBe(2);
    const together = Math.max(...trips.map((trip) => trip.keys[1]!.t));
    const apart = Math.min(...trips.map((trip) => trip.keys[2]!.t));
    expect(apart - together).toBeGreaterThanOrEqual(BREAK_DURATION_MS[0]);
    expect(apart - together).toBeLessThanOrEqual(BREAK_DURATION_MS[1]);
    const [a, b] = trips.map((trip) => bodyAt(trip, together + 1000));
    // Chacun regarde l'autre : son avant (-Z local) pointe vers lui.
    const facing = (from: typeof a, to: typeof a) =>
      -Math.sin(from!.yaw) * (to!.x - from!.x) - Math.cos(from!.yaw) * (to!.z - from!.z);
    expect(facing(a, b)).toBeGreaterThan(0);
    expect(facing(b, a)).toBeGreaterThan(0);
    expect(chattingPairs(state(), together + 1000)).toEqual([["a0", "a1"]]);
    expect(chattingPairs(state(), together - 1000)).toEqual([]);
    expect(ambientPoseOf(state(), "a0", together + 1000)).toEqual({ kind: "chatting", away: true });
  });

  it("l'un reçoit une tâche : les deux rentrent, dans le même calcul", () => {
    const { state, step } = start({ a: { agents: 2, seats: 4 } });
    const trips = [...state().trips.values()];
    const at = Math.max(...trips.map((trip) => trip.keys[1]!.t)) + 2000;
    step(at, new Set(["a1"]));
    expect(chattingPairs(state(), at)).toEqual([]);
    for (const trip of state().trips.values()) {
      expect(progressAt(trip, at + 3000)).toBeLessThan(progressAt(trip, at));
    }
    const [busy, other] = ["a0", "a1"].map((id) => state().trips.get(id)!);
    expect(endOf(busy!)).toBeLessThanOrEqual(endOf(other!));
  });

  it("un seul agent libre, ou une pièce de 3 postes (une place) : jamais de discussion", () => {
    const alone = simulate(worldOf({ a: { agents: 1, seats: 6 } }), { until: 2 * HOUR });
    const small = simulate(worldOf({ a: { agents: 3, seats: 3 } }), { until: 2 * HOUR });
    for (const { trip } of [...alone.departures, ...small.departures]) {
      expect(trip.kind).not.toBe("chat");
    }
  });

  it("compte pour deux dans le plafond de la scène, et jamais deux discussions de suite", () => {
    const world = worldOf(
      Object.fromEntries("abc".split("").map((id) => [id, { agents: 6, seats: 6 }])),
    );
    let most = 0;
    const { departures } = simulate(world, {
      until: 2 * HOUR,
      each: ({ trips }) => void (most = Math.max(most, trips.size)),
    });
    expect(most).toBeLessThanOrEqual(MAX_BREAKS_SCENE);
    expect(departures.some(({ trip }) => trip.kind === "chat")).toBe(true);
    for (const { id } of world.agents) {
      const kinds = departures.filter((d) => d.id === id).map((d) => d.trip.kind);
      kinds.slice(1).forEach((kind, i) => {
        expect(kind === "chat" && kinds[i] === "chat").toBe(false);
      });
    }
  });
});

describe("rendu à la demande : quand réveiller la scène", () => {
  const world = worldOf({ a: { agents: 1, seats: 3 } });

  it("aucun agent libre : aucun réveil", () => {
    const state = stepAmbiance(EMPTY_AMBIANCE, {
      world,
      free: new Set(),
      now: 0,
      random: () => 0.5,
    });
    expect(nextAmbianceEventAt(state, 0)).toBeNull();
    expect(isAmbianceMoving(state, 0)).toBe(false);
  });

  it("le prochain réveil est toujours à venir ; sur place, aucune image n'est demandée", () => {
    simulate(world, {
      until: HOUR,
      each: (state, now) => {
        const next = nextAmbianceEventAt(state, now);
        expect(next).not.toBeNull();
        expect(next!).toBeGreaterThan(now);
        const pose = ambientPoseOf(state, "a0", now);
        if (pose?.kind === "sipping") expect(isAmbianceMoving(state, now)).toBe(false);
        if (pose?.kind === "walking") expect(isAmbianceMoving(state, now)).toBe(true);
      },
    });
  });
});

describe("suspendAmbiance : onglet masqué, réglage désactivé, plan modifié", () => {
  it("tout le monde est à son poste, et la pause suivante garde son délai", () => {
    const world = worldOf({ a: { agents: 1, seats: 3 } });
    let at = 0;
    let running = EMPTY_AMBIANCE;
    simulate(world, {
      until: HOUR,
      each: (state, now) => {
        if (at === 0 && state.trips.size > 0) {
          at = now;
          running = state;
        }
      },
    });
    let state = suspendAmbiance(running, at);
    expect(state.trips.size + state.stretches.size).toBe(0);
    expect(nextAmbianceEventAt(state, at)).toBeNull();
    state = stepAmbiance(state, { world, free: everyone(world), now: at + 1000, random: () => 0 });
    state = stepAmbiance(state, {
      world,
      free: everyone(world),
      now: at + BREAK_INTERVAL_MS[0] - 1,
      random: () => 0,
    });
    expect(state.trips.size).toBe(0);
  });

  it("un agent retiré du plan est oublié", () => {
    const world = worldOf({ a: { agents: 2, seats: 4 } });
    const input = { free: everyone(world), random: () => 0 };
    let state = stepAmbiance(EMPTY_AMBIANCE, { ...input, world, now: 0 });
    state = stepAmbiance(state, { ...input, world, now: 20_000 });
    expect(state.trips.size).toBe(2);
    const smaller = worldOf({ a: { agents: 1, seats: 4 } });
    state = stepAmbiance(state, { ...input, world: smaller, now: 20_500 });
    expect([...state.trips.keys()]).toEqual(["a0"]);
    expect(state.clocks.has("a1")).toBe(false);
  });
});
