import { furnitureFootprint, workstationFootprint } from "./ambiance-furniture";
import type { AgentLiveState } from "./agent-bubble";
import type { AmbianceWorld } from "./ambiance-schedule";
import { BREAK_ROOM_PLACES } from "./break-room";
import type { BreakPlace } from "./break-trip";
import { DOOR_WIDTH, type Footprint } from "./building-grid";
import { roomFurnitureOf } from "./ceo-office";
import { CHAIR_OFFSET_Z, placeCharacters } from "./characters";
import type { FloorPlan, PlacedRoom, PlacedWorkstation } from "./floor-plan";
import {
  BODY_RADIUS,
  createPath,
  findRoute,
  withoutAligned,
  type Point,
  type WalkPath,
} from "./walk-route";

/** Identifiant de la salle de pause parmi les pièces du planificateur (jamais un identifiant de bureau). */
const BREAK_ROOM_ID = "break-room";
/** Pas de côté pour quitter la chaise sans traverser son dossier. */
const SIDE_STEP = 0.7;
/** Couloir derrière la chaise, au-delà de l'emprise du poste. */
const BEHIND_STATION = 0.1;
const PARTITION_HALF_THICKNESS = 0.06;
/** Demi-ouverture d'une porte, montants déduits. */
const DOOR_HALF_OPENING = DOOR_WIDTH / 2 - 0.07;

const boundsOf = ({ center, room }: PlacedRoom): Footprint => ({
  minX: center.x - room.width / 2,
  maxX: center.x + room.width / 2,
  minZ: center.z - room.depth / 2,
  maxZ: center.z + room.depth / 2,
});

const moved = (area: Footprint, by: Point): Footprint => ({
  minX: area.minX + by.x,
  maxX: area.maxX + by.x,
  minZ: area.minZ + by.z,
  maxZ: area.maxZ + by.z,
});

/** Ce qu'un agent contourne dans une pièce : postes, meubles (on marche sur un tapis), comptoir. */
function roomObstacles(room: PlacedRoom): Footprint[] {
  const furniture = roomFurnitureOf(room).filter((item) => item.kind !== "rug");
  const items = room.coffeeCorner ? [...furniture, room.coffeeCorner.counter] : furniture;
  return [
    ...room.workstations.map(workstationFootprint),
    ...items.map((item) => moved(furnitureFootprint(item), room.center)),
  ];
}

/** Une place occupée ne se traverse pas : un corps autour d'elle. */
const standingArea = ({ x, z }: Point): Footprint => ({
  minX: x - BODY_RADIUS,
  maxX: x + BODY_RADIUS,
  minZ: z - BODY_RADIUS,
  maxZ: z + BODY_RADIUS,
});

/** Porte entre deux pièces qui partagent un côté : son milieu, et la cloison de part et d'autre. */
interface Doorway {
  readonly center: Point;
  readonly partition: readonly Footprint[];
}

function doorwayBetween(a: PlacedRoom, b: PlacedRoom): Doorway | null {
  const dx = b.slot.x - a.slot.x;
  const dy = b.slot.y - a.slot.y;
  if (Math.abs(dx) + Math.abs(dy) !== 1) return null;
  const area = boundsOf(a);
  const T = PARTITION_HALF_THICKNESS;
  if (dx !== 0) {
    const x = dx > 0 ? area.maxX : area.minX;
    const { z } = a.center;
    return {
      center: { x, z },
      partition: [
        { minX: x - T, maxX: x + T, minZ: area.minZ, maxZ: z - DOOR_HALF_OPENING },
        { minX: x - T, maxX: x + T, minZ: z + DOOR_HALF_OPENING, maxZ: area.maxZ },
      ],
    };
  }
  const z = dy > 0 ? area.maxZ : area.minZ;
  const { x } = a.center;
  return {
    center: { x, z },
    partition: [
      { minX: area.minX, maxX: x - DOOR_HALF_OPENING, minZ: z - T, maxZ: z + T },
      { minX: x + DOOR_HALF_OPENING, maxX: area.maxX, minZ: z - T, maxZ: z + T },
    ],
  };
}

/** Sorties d'un poste : de la chaise, un pas de côté (à gauche ou à droite), puis derrière le poste. */
function exitsOf(station: PlacedWorkstation): Point[][] {
  const { position, rotationY } = station;
  const cos = Math.cos(rotationY);
  const sin = Math.sin(rotationY);
  const toFloor = (x: number, z: number): Point => ({
    x: position.x + x * cos + z * sin,
    z: position.z - x * sin + z * cos,
  });
  const own = workstationFootprint({ ...station, position: { x: 0, z: 0 }, rotationY: 0 });
  const behind = own.maxZ + BODY_RADIUS + BEHIND_STATION;
  return [-SIDE_STEP, SIDE_STEP].map((side) => [
    toFloor(0, CHAIR_OFFSET_Z),
    toFloor(side, CHAIR_OFFSET_Z),
    toFloor(side, behind),
  ]);
}

/** Une place d'une pièce, en coordonnées de l'étage, avec le dernier point du couloir qui y mène. */
interface Target {
  readonly id: string;
  readonly kind: BreakPlace["kind"];
  readonly at: Point;
  readonly approach: Point;
  readonly yaw: number;
  readonly seatY?: number;
}

const onFloor = (point: Point, center: Point): Point => ({
  x: point.x + center.x,
  z: point.z + center.z,
});

const coffeeTargets = (room: PlacedRoom): Target[] =>
  (room.coffeeCorner?.places ?? []).map((place, index) => {
    const at = onFloor(place, room.center);
    return {
      id: `${room.officeId}:coffee:${index}`,
      kind: "coffee",
      at,
      approach: at,
      yaw: place.rotationY,
    };
  });

const breakRoomTargets = (room: PlacedRoom): Target[] =>
  BREAK_ROOM_PLACES.map((place, index) => ({
    id: `${BREAK_ROOM_ID}:${index}`,
    kind: "break-room",
    at: onFloor(place, room.center),
    approach: onFloor(place.approach, room.center),
    yaw: place.rotationY,
    seatY: place.seatY,
  }));

/** Le plus court des trajets poste → place, par l'un ou l'autre côté de la chaise. */
function shortestPath(
  station: PlacedWorkstation,
  target: Target,
  obstacles: readonly Footprint[],
  bounds: Footprint,
  doors: readonly Point[],
): WalkPath | null {
  let best: WalkPath | null = null;
  for (const exit of exitsOf(station)) {
    const route = findRoute(exit[exit.length - 1]!, target.approach, obstacles, bounds, doors);
    if (!route) continue;
    const seat = target.approach === target.at ? [] : [target.at];
    const path = createPath(withoutAligned([...exit.slice(0, -1), ...route, ...seat]));
    if (best === null || path.length < best.length) best = path;
  }
  return best;
}

/**
 * L'étage vu par le planificateur (#345, #250) : les agents des bureaux standards et leurs pauses
 * possibles. Les trajets sont calculés une seule fois par poste, à sa première pause : dans la pièce
 * pour le coin café ; par la porte mitoyenne pour la salle de pause, si elle partage un côté avec le
 * bureau (sinon, le coin café : jamais de téléportation). La salle de pause passe en premier.
 */
export function buildAmbianceWorld(plan: FloorPlan): AmbianceWorld {
  const lounge = plan.rooms.find((room) => room.kind === "break");
  const homes = new Map<string, { room: PlacedRoom; roomId: string; station: PlacedWorkstation }>();
  for (const room of plan.rooms) {
    if (room.kind !== "standard" || room.officeId === null) continue;
    for (const station of room.workstations) {
      if (!station.occupant || station.occupant.ceo) continue;
      homes.set(station.occupant.id, { room, roomId: room.officeId, station });
    }
  }
  const seats = new Map(plan.rooms.map((room) => [room.officeId, room.seats]));
  const cache = new Map<string, readonly BreakPlace[]>();

  const placesFrom = (agentId: string): BreakPlace[] => {
    const home = homes.get(agentId);
    if (!home) return [];
    const { room, roomId, station } = home;
    const obstacles = roomObstacles(room);
    const coffee = coffeeTargets(room);
    const seatYaw = station.rotationY;
    const toPlace = (target: Target, path: WalkPath | null, rooms: string[]): BreakPlace[] =>
      path
        ? [
            {
              id: target.id,
              kind: target.kind,
              rooms,
              path,
              seatYaw,
              placeYaw: target.yaw,
              ...(target.seatY === undefined ? {} : { seatY: target.seatY }),
            },
          ]
        : [];
    const others = (target: Target) =>
      coffee.filter((other) => other !== target).map((other) => standingArea(other.at));
    const nearby = coffee.flatMap((target) => {
      const path = shortestPath(
        station,
        target,
        [...obstacles, ...others(target)],
        boundsOf(room),
        [],
      );
      return toPlace(target, path, [roomId]);
    });
    const doorway = lounge ? doorwayBetween(room, lounge) : null;
    if (!lounge || !doorway) return nearby;
    const a = boundsOf(room);
    const b = boundsOf(lounge);
    const both: Footprint = {
      minX: Math.min(a.minX, b.minX),
      maxX: Math.max(a.maxX, b.maxX),
      minZ: Math.min(a.minZ, b.minZ),
      maxZ: Math.max(a.maxZ, b.maxZ),
    };
    const crossing = [
      ...obstacles,
      ...roomObstacles(lounge),
      ...doorway.partition,
      ...coffee.map((target) => standingArea(target.at)),
    ];
    const lounging = breakRoomTargets(lounge).flatMap((target) => {
      const path = shortestPath(station, target, crossing, both, [doorway.center]);
      return toPlace(target, path, [roomId, BREAK_ROOM_ID]);
    });
    return [...lounging, ...nearby];
  };

  return {
    agents: [...homes].map(([id, { roomId }]) => ({ id, roomId })),
    seatsOf: (roomId) => seats.get(roomId) ?? 0,
    placesOf: (agentId) => {
      let places = cache.get(agentId);
      if (!places) {
        places = placesFrom(agentId);
        cache.set(agentId, places);
      }
      return places;
    },
  };
}

/**
 * Clé de ce dont dépendent les trajets (pièces, postes, ambiances, qui est assis où). Une autre clé :
 * les trajets en cours ne valent plus rien, tout le monde est rassis (salle de pause supprimée
 * comprise). Un nom, une couleur ou un écran partagé ne la changent pas.
 */
export const worldKey = (plan: FloorPlan): string =>
  JSON.stringify(
    plan.rooms.map((room) => [
      room.officeId,
      room.kind,
      room.ambiance,
      room.center,
      room.room,
      room.backWalls,
      room.workstations.map((station) => station.occupant?.id ?? null),
    ]),
  );

/**
 * Agents libres (règle 1 de #244) : aucune activité en direct (ni travail, ni accord attendu, ni
 * « terminé » ou « échec » affiché) et aucun écran partagé, dont l'indicateur reste au poste.
 */
export function freeAgentsOf(
  plan: FloorPlan,
  live: Readonly<Record<string, AgentLiveState | undefined>>,
): Set<string> {
  const sharing = new Set(
    plan.rooms.flatMap((room) =>
      room.workstations.flatMap(({ occupant }) => (occupant?.sharingScreen ? [occupant.id] : [])),
    ),
  );
  return new Set(
    plan.rooms
      .flatMap((room) => placeCharacters(room.workstations))
      .map((character) => character.agentId)
      .filter((id) => !sharing.has(id) && (live[id]?.activity ?? "idle") === "idle"),
  );
}
