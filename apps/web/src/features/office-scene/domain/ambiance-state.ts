import type { AmbientPose } from "./agent-pose";
import { bodyAt, directionAt, isReturning, type Trip } from "./break-trip";

// L'état du planificateur d'ambiance et ce que la scène y lit ; les décisions sont dans `ambiance-schedule.ts`.

/** Horloge d'un agent. `freeSince` nul : il travaille, attend un accord, ou affiche un résultat. */
export interface AgentClock {
  readonly freeSince: number | null;
  readonly nextBreakAt: number;
  readonly nextStretchAt: number;
  readonly lastBreakEnd: number | null;
  readonly lastStretchEnd: number | null;
  readonly lastBreakWasChat: boolean;
}

/** État du planificateur, immuable : purement visuel, jamais enregistré ni envoyé. */
export interface AmbianceState {
  readonly clocks: ReadonlyMap<string, AgentClock>;
  readonly trips: ReadonlyMap<string, Trip>;
  /** Étirements en cours : agent → instant de fin. */
  readonly stretches: ReadonlyMap<string, number>;
}

export const EMPTY_AMBIANCE: AmbianceState = {
  clocks: new Map(),
  trips: new Map(),
  stretches: new Map(),
};

export const BUSY_CLOCK: AgentClock = {
  freeSince: null,
  nextBreakAt: Infinity,
  nextStretchAt: Infinity,
  lastBreakEnd: null,
  lastStretchEnd: null,
  lastBreakWasChat: false,
};

/**
 * Tout le monde est assis à son poste, tout de suite : réglage désactivé, onglet masqué, plan modifié.
 * Les fins de pause sont gardées : reprendre ne rapproche pas deux pauses.
 */
export function suspendAmbiance(state: AmbianceState, now: number): AmbianceState {
  const clocks = new Map(
    [...state.clocks].map(([id, clock]): [string, AgentClock] => {
      const trip = state.trips.get(id);
      return [
        id,
        {
          ...BUSY_CLOCK,
          lastBreakEnd: trip ? now : clock.lastBreakEnd,
          lastBreakWasChat: trip ? trip.kind === "chat" : clock.lastBreakWasChat,
          lastStretchEnd: state.stretches.has(id) ? now : clock.lastStretchEnd,
        },
      ];
    }),
  );
  return { clocks, trips: new Map(), stretches: new Map() };
}

/** Paires qui discutent (les deux sont arrivés, aucun n'est reparti), pour leur bulle d'icônes. */
export function chattingPairs(state: AmbianceState, now: number): [string, string][] {
  return [...state.trips.values()].flatMap((trip): [string, string][] => {
    const other = trip.partnerId === undefined ? undefined : state.trips.get(trip.partnerId);
    if (!other || other.partnerId !== trip.agentId || trip.agentId > other.agentId) return [];
    const present = (one: Trip) => bodyAt(one, now).atPlace && !isReturning(one, now);
    return present(trip) && present(other) ? [[trip.agentId, other.agentId]] : [];
  });
}

/** Pose d'ambiance d'un agent ; `null` : il est assis, sa pose est celle de son activité. */
export function ambientPoseOf(
  state: AmbianceState,
  agentId: string,
  now: number,
): AmbientPose | null {
  const trip = state.trips.get(agentId);
  if (trip) {
    const body = bodyAt(trip, now);
    if (!body.away) return null;
    if (body.moving) return { kind: "walking", away: true };
    if (!body.atPlace || trip.recalled) return { kind: "standing", away: true };
    if (trip.kind !== "chat") return { kind: "sipping", away: true };
    const together = chattingPairs(state, now).some((pair) => pair.includes(agentId));
    return { kind: together ? "chatting" : "standing", away: true };
  }
  const until = state.stretches.get(agentId);
  return until !== undefined && now < until ? { kind: "stretch", away: false } : null;
}

/** Un agent marche : la scène demande des images. Sur place ou assis, aucune. */
export const isAmbianceMoving = (state: AmbianceState, now: number): boolean =>
  [...state.trips.values()].some((trip) => directionAt(trip, now) !== 0);

/** Prochain instant où l'état change ; `null` : rien de prévu, aucun réveil à programmer. */
export function nextAmbianceEventAt(state: AmbianceState, now: number): number | null {
  const upcoming = [
    ...[...state.clocks.values()].flatMap((clock) => [clock.nextBreakAt, clock.nextStretchAt]),
    ...[...state.trips.values()].flatMap((trip) => trip.keys.map((key) => key.t)),
    ...state.stretches.values(),
  ].filter((at) => at > now && at < Infinity);
  return upcoming.length === 0 ? null : Math.min(...upcoming);
}
