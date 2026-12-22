import { SEAT_TOP_Y } from "./characters";
import { headingAt, headingTowards, pointAt, type WalkPath } from "./walk-route";

/** Vitesse de marche (unités de scène par milliseconde : 1,6 unité/s). */
export const WALK_SPEED = 0.0016;
/** Retour à son poste quand une tâche arrive : une fois et demie plus vite. */
export const HURRY_SPEED = WALK_SPEED * 1.5;
/** Hauteur des hanches debout : les jambes tendues touchent le sol. */
export const STANDING_HIP_Y = 0.8;
/** Écart minimal entre les centres de deux agents loin de leur poste. */
export const SEPARATION = 0.6;
/** Distance parcourue pendant que l'agent se lève (ou s'assoit). */
const RISE_DISTANCE = 0.6;
/** Pas de temps de la vérification des croisements. */
const SAMPLE_MS = 100;

/** Une pause possible : une place, et le trajet pour s'y rendre depuis le poste de l'agent. */
export interface BreakPlace {
  readonly id: string;
  /** Coin café de sa pièce (#246) ou salle de pause voisine (#250). */
  readonly kind: "coffee" | "break-room";
  /** Pièces traversées : deux trajets sans pièce commune ne se croisent jamais. */
  readonly rooms: readonly string[];
  readonly path: WalkPath;
  /** Cap de l'agent assis à son poste, puis arrivé à sa place. */
  readonly seatYaw: number;
  readonly placeYaw: number;
  /** Place assise (canapé) : hauteur du coussin. Absente : on reste debout. */
  readonly seatY?: number;
}

/** Repère du trajet : à l'instant `t` (ms), l'agent est à la distance `s` de son poste. */
export interface TripKey {
  readonly t: number;
  readonly s: number;
}

/**
 * Pause en cours d'un agent. Toute la marche tient dans `keys` : une distance le long d'un trajet fixe,
 * linéaire entre deux repères. Interrompre une pause revient à remplacer les repères restants : le
 * retour suit le même chemin (le plus court) depuis la position courante, à tout moment.
 */
export interface Trip {
  readonly agentId: string;
  readonly kind: "coffee" | "break-room" | "chat";
  readonly place: BreakPlace;
  readonly keys: readonly TripKey[];
  /** L'autre agent d'une discussion (#249). */
  readonly partnerId?: string;
  /** Rappelé à son poste (une tâche est arrivée) : plus rien ne le retarde. */
  readonly recalled?: true;
}

export function planTrip(
  agentId: string,
  place: BreakPlace,
  { departAt, stayMs }: { departAt: number; stayMs: number },
): Trip {
  const walk = place.path.length / WALK_SPEED;
  const arriveAt = departAt + walk;
  const leaveAt = arriveAt + stayMs;
  return {
    agentId,
    kind: place.kind,
    place,
    keys: [
      { t: departAt, s: 0 },
      { t: arriveAt, s: place.path.length },
      { t: leaveAt, s: place.path.length },
      { t: leaveAt + walk, s: 0 },
    ],
  };
}

/** Fin du trajet : l'agent est de nouveau assis à son poste. */
export const endOf = (trip: Trip): number => trip.keys[trip.keys.length - 1]!.t;

/** Dernier départ vers le poste. */
export const leavesAt = (trip: Trip): number => trip.keys[trip.keys.length - 2]!.t;

/** L'agent est sur le chemin du retour, sans autre arrêt prévu. */
export const isReturning = (trip: Trip, now: number): boolean => now >= leavesAt(trip);

/** Distance au poste, le long du trajet, à l'instant `at`. */
export function progressAt({ keys }: Trip, at: number): number {
  if (at <= keys[0]!.t) return keys[0]!.s;
  for (let i = 1; i < keys.length; i += 1) {
    const a = keys[i - 1]!;
    const b = keys[i]!;
    if (at < b.t) return a.s + ((b.s - a.s) * (at - a.t)) / (b.t - a.t);
  }
  return keys[keys.length - 1]!.s;
}

/** Sens de la marche à l'instant `at` : vers la place (1), vers le poste (-1), immobile (0). */
export function directionAt({ keys }: Trip, at: number): 1 | 0 | -1 {
  if (at < keys[0]!.t) return 0;
  const next = keys.findIndex((key) => at < key.t);
  if (next <= 0) return 0;
  return Math.sign(keys[next]!.s - keys[next - 1]!.s) as 1 | 0 | -1;
}

/** Position et posture d'un agent, à écrire telles quelles dans la scène. */
export interface AgentBody {
  readonly x: number;
  /** Hauteur des hanches. */
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly standing: boolean;
  /** Il n'est pas sur sa chaise. */
  readonly away: boolean;
  readonly moving: boolean;
  readonly atPlace: boolean;
}

const smooth = (t: number): number => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

export function bodyAt(trip: Trip, at: number): AgentBody {
  const { place } = trip;
  const { path } = place;
  const s = progressAt(trip, at);
  const { x, z } = pointAt(path, s);
  const direction = directionAt(trip, at);
  const away = s > 0;
  const atPlace = away && s >= path.length;
  const fromSeat = smooth(s / RISE_DISTANCE);
  const toPlace = place.seatY === undefined ? 1 : smooth((path.length - s) / RISE_DISTANCE);
  const floorOf = (seat: number, risen: number) => seat + (STANDING_HIP_Y - seat) * risen;
  const y = toPlace < 1 ? floorOf(place.seatY!, toPlace) : floorOf(SEAT_TOP_Y, fromSeat);
  // À l'arrêt en chemin (il laisse passer quelqu'un), il regarde vers sa place.
  const yaw = !away
    ? place.seatYaw
    : atPlace
      ? place.placeYaw
      : headingAt(path, s, direction === 0 ? 1 : direction);
  return {
    x,
    y,
    z,
    yaw,
    standing: Math.min(fromSeat, toPlace) > 0.5,
    away,
    moving: direction !== 0,
    atPlace,
  };
}

/** Le même trajet avec d'autres repères à partir de l'instant présent. */
export const withKeys = (trip: Trip, keys: readonly TripKey[]): Trip => ({ ...trip, keys });

/**
 * Retour au poste depuis la position courante, à `speed`, après `delayMs` d'arrêt sur place ; `null` si
 * l'agent n'a pas encore quitté sa chaise (la pause est simplement annulée).
 */
export function headHome(trip: Trip, now: number, speed: number, delayMs = 0): Trip | null {
  const s = progressAt(trip, now);
  if (s <= 0) return null;
  const leaveAt = now + delayMs;
  return withKeys(trip, [
    ...(delayMs > 0 ? [{ t: now, s }] : []),
    { t: leaveAt, s },
    { t: leaveAt + s / speed, s: 0 },
  ]);
}

/** La place d'une discussion : la même, tournée vers celle de l'autre agent (#249). */
export function facing(place: BreakPlace, other: BreakPlace): BreakPlace {
  const from = pointAt(place.path, place.path.length);
  const to = pointAt(other.path, other.path.length);
  return { ...place, placeYaw: headingTowards(to.x - from.x, to.z - from.z) };
}

const shareRoom = (a: Trip, b: Trip): boolean =>
  a.place.rooms.some((room) => b.place.rooms.includes(room));

/**
 * Plus petite distance entre deux agents loin de leur poste, de `from` à la fin de leurs trajets
 * (`Infinity` s'ils ne sont jamais debout en même temps dans une même pièce). Les trajets sont connus
 * d'avance : un croisement se prévoit au lieu de s'éviter en marchant.
 */
export function closestApproach(a: Trip, b: Trip, from: number, until = Infinity): number {
  if (!shareRoom(a, b)) return Infinity;
  const start = Math.max(from, a.keys[0]!.t, b.keys[0]!.t);
  const end = Math.min(endOf(a), endOf(b), until);
  let closest = Infinity;
  for (let at = start; at <= end; at += SAMPLE_MS) {
    const sa = progressAt(a, at);
    const sb = progressAt(b, at);
    if (sa <= 0 || sb <= 0) continue;
    const pa = pointAt(a.place.path, sa);
    const pb = pointAt(b.place.path, sb);
    closest = Math.min(closest, Math.hypot(pa.x - pb.x, pa.z - pb.z));
  }
  return closest;
}
