import type { Footprint } from "./building-grid";

export interface Point {
  readonly x: number;
  readonly z: number;
}

/** Demi-largeur d'un agent qui marche : l'écart gardé avec les postes, les meubles et les murs. */
export const BODY_RADIUS = 0.3;
/** Départage deux trajets de même longueur : le moins de coudes possible. */
const TURN_COST = 0.01;

interface Node {
  readonly cost: number;
  readonly state: number;
}

/** File de priorité minimale (tas binaire) : le trajet le plus court se cherche une fois par départ. */
class MinHeap {
  private readonly items: Node[] = [];

  push(node: Node): void {
    const { items } = this;
    let at = items.push(node) - 1;
    while (at > 0) {
      const parent = (at - 1) >> 1;
      if (items[parent]!.cost <= node.cost) break;
      items[at] = items[parent]!;
      at = parent;
    }
    items[at] = node;
  }

  pop(): Node | undefined {
    const { items } = this;
    const top = items[0];
    const last = items.pop();
    if (top === undefined || last === undefined || items.length === 0) return top;
    let at = 0;
    for (;;) {
      let child = 2 * at + 1;
      if (child >= items.length) break;
      if (child + 1 < items.length && items[child + 1]!.cost < items[child]!.cost) child += 1;
      if (items[child]!.cost >= last.cost) break;
      items[at] = items[child]!;
      at = child;
    }
    items[at] = last;
    return top;
  }
}

const inflate = (area: Footprint, margin: number): Footprint => ({
  minX: area.minX - margin,
  maxX: area.maxX + margin,
  minZ: area.minZ - margin,
  maxZ: area.maxZ + margin,
});

const EPSILON = 1e-6;
const distinct = (values: number[], min: number, max: number): number[] =>
  values
    .filter((value) => value >= min - EPSILON && value <= max + EPSILON)
    .sort((a, b) => a - b)
    .filter((value, index, all) => index === 0 || value - all[index - 1]! > EPSILON);
const indexOf = (values: readonly number[], value: number): number =>
  values.findIndex((candidate) => Math.abs(candidate - value) <= EPSILON);

/**
 * Trajet le plus court de `from` à `to` par des couloirs droits (parallèles aux murs), à
 * `BODY_RADIUS` au moins de tout obstacle ; `null` s'il n'y a pas de passage. Les couloirs possibles
 * longent les obstacles et passent par le départ, l'arrivée et `lanes` (le milieu d'une porte) : une
 * petite grille, parcourue une fois par trajet (jamais par image). Fonction pure.
 */
export function findRoute(
  from: Point,
  to: Point,
  obstacles: readonly Footprint[],
  bounds: Footprint,
  lanes: readonly Point[] = [],
): Point[] | null {
  if (Math.abs(from.x - to.x) <= EPSILON && Math.abs(from.z - to.z) <= EPSILON) return [from];
  const blocked = obstacles.map((obstacle) => inflate(obstacle, BODY_RADIUS));
  const inside = inflate(bounds, -BODY_RADIUS);
  const stops = [from, to, ...lanes];
  const xs = distinct(
    [...stops.map((p) => p.x), ...blocked.flatMap((o) => [o.minX, o.maxX])],
    inside.minX,
    inside.maxX,
  );
  const zs = distinct(
    [...stops.map((p) => p.z), ...blocked.flatMap((o) => [o.minZ, o.maxZ])],
    inside.minZ,
    inside.maxZ,
  );
  const start = { i: indexOf(xs, from.x), j: indexOf(zs, from.z) };
  const goal = { i: indexOf(xs, to.x), j: indexOf(zs, to.z) };
  if (start.i < 0 || start.j < 0 || goal.i < 0 || goal.j < 0) return null;

  const isFree = (a: Point, b: Point): boolean => {
    const minX = Math.min(a.x, b.x);
    const maxX = Math.max(a.x, b.x);
    const minZ = Math.min(a.z, b.z);
    const maxZ = Math.max(a.z, b.z);
    return !blocked.some(
      (o) =>
        maxX > o.minX + EPSILON &&
        minX < o.maxX - EPSILON &&
        maxZ > o.minZ + EPSILON &&
        minZ < o.maxZ - EPSILON,
    );
  };
  if (!isFree(from, from) || !isFree(to, to)) return null;

  // Un état = un croisement et l'axe d'arrivée (0 : le long de X, 1 : le long de Z), pour compter les coudes.
  const stateOf = (i: number, j: number, axis: number) => (j * xs.length + i) * 2 + axis;
  const best = new Float64Array(xs.length * zs.length * 2).fill(Infinity);
  const previous = new Int32Array(best.length).fill(-1);
  const heap = new MinHeap();
  for (const axis of [0, 1]) {
    const state = stateOf(start.i, start.j, axis);
    best[state] = 0;
    heap.push({ cost: 0, state });
  }
  const steps = [
    { di: 1, dj: 0, axis: 0 },
    { di: -1, dj: 0, axis: 0 },
    { di: 0, dj: 1, axis: 1 },
    { di: 0, dj: -1, axis: 1 },
  ];
  let arrived = -1;
  for (let node = heap.pop(); node !== undefined; node = heap.pop()) {
    if (node.cost > best[node.state]!) continue;
    const cell = node.state >> 1;
    const i = cell % xs.length;
    const j = (cell - i) / xs.length;
    if (i === goal.i && j === goal.j) {
      arrived = node.state;
      break;
    }
    const here = { x: xs[i]!, z: zs[j]! };
    for (const { di, dj, axis } of steps) {
      const x = xs[i + di];
      const z = zs[j + dj];
      if (x === undefined || z === undefined) continue;
      const next = { x, z };
      const turn = (node.state & 1) === axis ? 0 : TURN_COST;
      const cost = node.cost + Math.abs(next.x - here.x) + Math.abs(next.z - here.z) + turn;
      const state = stateOf(i + di, j + dj, axis);
      if (cost >= best[state]! || !isFree(here, next)) continue;
      best[state] = cost;
      previous[state] = node.state;
      heap.push({ cost, state });
    }
  }
  if (arrived < 0) return null;

  const points: Point[] = [];
  for (let state = arrived; state >= 0; state = previous[state]!) {
    const cell = state >> 1;
    const i = cell % xs.length;
    points.push({ x: xs[i]!, z: zs[(cell - i) / xs.length]! });
  }
  return withoutAligned(points.reverse());
}

/** Retire les points intermédiaires alignés : il ne reste que les coudes. */
export function withoutAligned(points: readonly Point[]): Point[] {
  return points.filter((point, index) => {
    const before = points[index - 1];
    const after = points[index + 1];
    if (!before || !after) return true;
    const cross =
      (point.x - before.x) * (after.z - point.z) - (point.z - before.z) * (after.x - point.x);
    return Math.abs(cross) > EPSILON;
  });
}

/** Trajet parcouru : ses points et la distance cumulée à chacun. */
export interface WalkPath {
  readonly points: readonly Point[];
  readonly distances: readonly number[];
  readonly length: number;
}

export function createPath(points: readonly Point[]): WalkPath {
  const distances: number[] = [];
  let length = 0;
  points.forEach((point, index) => {
    const before = points[index - 1];
    if (before) length += Math.hypot(point.x - before.x, point.z - before.z);
    distances.push(length);
  });
  return { points, distances, length };
}

/** Indice du segment qui contient la distance `s`. */
function segmentAt(path: WalkPath, s: number): number {
  let index = 0;
  while (index < path.points.length - 2 && s > path.distances[index + 1]!) index += 1;
  return index;
}

/** Point à la distance `s` du départ, bornée au trajet. */
export function pointAt(path: WalkPath, s: number): Point {
  const along = Math.min(path.length, Math.max(0, s));
  const index = segmentAt(path, along);
  const a = path.points[index]!;
  const b = path.points[index + 1] ?? a;
  const span = (path.distances[index + 1] ?? 0) - path.distances[index]!;
  const t = span > 0 ? (along - path.distances[index]!) / span : 0;
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
}

/** Cap d'un personnage qui regarde vers (`dx`, `dz`) : son avant est -Z local. */
export const headingTowards = (dx: number, dz: number): number => Math.atan2(-dx, -dz);

/** Cap à la distance `s`, dans le sens de la marche (`direction` : 1 à l'aller, -1 au retour). */
export function headingAt(path: WalkPath, s: number, direction: 1 | -1): number {
  const index = segmentAt(path, Math.min(path.length, Math.max(0, s)));
  const a = path.points[index]!;
  const b = path.points[index + 1] ?? a;
  return headingTowards((b.x - a.x) * direction, (b.z - a.z) * direction);
}

/** Rapproche le cap `from` de `to` d'au plus `step` radians, par le côté le plus court. */
export function turnTowards(from: number, to: number, step: number): number {
  const gap = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return Math.abs(gap) <= step ? to : from + Math.sign(gap) * step;
}
