import type { AmbientPose } from "./agent-pose";
import {
  HURRY_SPEED,
  SEPARATION,
  WALK_SPEED,
  bodyAt,
  closestApproach,
  directionAt,
  endOf,
  facing,
  headHome,
  isReturning,
  planTrip,
  progressAt,
  withKeys,
  type BreakPlace,
  type Trip,
  type TripKey,
} from "./break-trip";

// Règles 1 à 5 de l'épopée #244 : toutes les valeurs du planificateur, au même endroit (#247).

/** Temps libre avant de pouvoir bouger. */
export const MIN_FREE_BEFORE_BREAK_MS = 20_000;
/** Délai entre la fin d'une pause et la suivante, tiré au hasard. */
export const BREAK_INTERVAL_MS = [120_000, 240_000] as const;
/** Durée sur place, trajet exclu. */
export const BREAK_DURATION_MS = [15_000, 30_000] as const;
/** Délai entre deux étirements (#248), et durée d'un étirement. */
export const STRETCH_INTERVAL_MS = [60_000, 120_000] as const;
export const STRETCH_DURATION_MS = [3_000, 5_000] as const;
/** Agents en pause en même temps dans toute la scène. */
export const MAX_BREAKS_SCENE = 4;
/** Un agent en pause par tranche de trois postes d'une pièce. */
export const SEATS_PER_BREAK = 3;
/** Part des pauses qui deviennent une discussion quand un collègue est libre (#249). */
export const CHAT_SHARE = 0.4;
/** Départ impossible (plafond, place prise, croisement) : nouvel essai après ce délai. */
export const RETRY_MS = 5_000;

const PEOPLE_IN_CHAT = 2;
/** Décalages essayés pour que deux agents ne se croisent pas. */
const OFFSET_STEP_MS = 500;
const MAX_OFFSET_MS = 15_000;
/** Passes de résolution des croisements après une interruption. */
const MAX_RESOLUTION_ROUNDS = 12;

export const maxBreaksInRoom = (seats: number): number => Math.ceil(seats / SEATS_PER_BREAK);

/** Ce que le planificateur sait de l'étage : qui est où, et les pauses à sa portée. */
export interface AmbianceWorld {
  readonly agents: readonly { readonly id: string; readonly roomId: string }[];
  seatsOf(roomId: string): number;
  /** Places accessibles depuis le poste de l'agent, par ordre de préférence. */
  placesOf(agentId: string): readonly BreakPlace[];
}

/** Horloge d'un agent. `freeSince` nul : il travaille, attend un accord, ou affiche un résultat. */
interface AgentClock {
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

const BUSY_CLOCK: AgentClock = {
  freeSince: null,
  nextBreakAt: Infinity,
  nextStretchAt: Infinity,
  lastBreakEnd: null,
  lastStretchEnd: null,
  lastBreakWasChat: false,
};

export interface AmbianceInput {
  readonly world: AmbianceWorld;
  /** Agents libres : sans tâche, sans accord attendu, sans « terminé » ni « échec » affiché. */
  readonly free: ReadonlySet<string>;
  readonly now: number;
  /** Aléa injecté, dans [0, 1[. */
  readonly random: () => number;
}

const between = ([min, max]: readonly [number, number], random: () => number): number =>
  min + random() * (max - min);

/** Un pas du planificateur : copie de travail de l'état, modifiée par étapes puis rendue. */
class Step {
  private readonly clocks: Map<string, AgentClock>;
  private readonly trips: Map<string, Trip>;
  private readonly stretches: Map<string, number>;

  constructor(
    state: AmbianceState,
    private readonly input: AmbianceInput,
  ) {
    this.clocks = new Map(state.clocks);
    this.trips = new Map(state.trips);
    this.stretches = new Map(state.stretches);
  }

  run(): AmbianceState {
    this.forgetMissingAgents();
    this.finishBreaks();
    this.finishStretches();
    this.followFreedom();
    this.startBreaks();
    this.startStretches();
    const { clocks, trips, stretches } = this;
    return { clocks, trips, stretches };
  }

  private clock(id: string): AgentClock {
    return this.clocks.get(id) ?? BUSY_CLOCK;
  }

  private setClock(id: string, change: Partial<AgentClock>): void {
    this.clocks.set(id, { ...this.clock(id), ...change });
  }

  private forgetMissingAgents(): void {
    const known = new Set(this.input.world.agents.map((agent) => agent.id));
    for (const map of [this.clocks, this.trips, this.stretches]) {
      for (const id of [...map.keys()]) if (!known.has(id)) map.delete(id);
    }
  }

  private finishBreaks(): void {
    const { now, random } = this.input;
    for (const [id, trip] of [...this.trips]) {
      if (now < endOf(trip)) continue;
      this.trips.delete(id);
      const free = this.clock(id).freeSince !== null;
      this.setClock(id, {
        lastBreakEnd: now,
        lastBreakWasChat: trip.kind === "chat",
        nextBreakAt: free ? now + between(BREAK_INTERVAL_MS, random) : Infinity,
      });
    }
  }

  private finishStretches(): void {
    const { now, random } = this.input;
    for (const [id, until] of [...this.stretches]) {
      if (now < until) continue;
      this.stretches.delete(id);
      this.setClock(id, {
        lastStretchEnd: now,
        nextStretchAt: now + between(STRETCH_INTERVAL_MS, random),
      });
    }
  }

  /** Qui vient de se libérer (délais tirés au hasard : départs décalés), qui vient d'être occupé. */
  private followFreedom(): void {
    const { world, free, now, random } = this.input;
    const recalled: Trip[] = [];
    for (const { id } of world.agents) {
      const clock = this.clock(id);
      if (free.has(id) && clock.freeSince === null) {
        const { lastBreakEnd, lastStretchEnd } = clock;
        const settled = now + MIN_FREE_BEFORE_BREAK_MS;
        this.setClock(id, {
          freeSince: now,
          nextBreakAt: Math.max(
            settled + random() * BREAK_INTERVAL_MS[1],
            lastBreakEnd === null ? 0 : lastBreakEnd + between(BREAK_INTERVAL_MS, random),
          ),
          nextStretchAt: Math.max(
            settled + random() * STRETCH_INTERVAL_MS[1],
            lastStretchEnd === null ? 0 : lastStretchEnd + between(STRETCH_INTERVAL_MS, random),
          ),
        });
      } else if (!free.has(id)) {
        if (clock.freeSince !== null || !this.clocks.has(id)) {
          this.setClock(id, { freeSince: null, nextBreakAt: Infinity, nextStretchAt: Infinity });
        }
        if (this.stretches.delete(id)) this.setClock(id, { lastStretchEnd: now });
        const trip = this.trips.get(id);
        if (trip && !trip.recalled) recalled.push(trip);
      }
    }
    if (recalled.length === 0) return;
    for (const trip of recalled) this.recall(trip);
    for (const trip of recalled) this.releasePartner(trip);
    this.resolveCrossings();
  }

  /** Une tâche est arrivée : demi-tour immédiat, au pas pressé, par le même chemin. */
  private recall(trip: Trip): void {
    const { now } = this.input;
    const home = headHome(trip, now, HURRY_SPEED);
    if (home) this.trips.set(trip.agentId, { ...home, recalled: true });
    else this.cancel(trip.agentId);
  }

  /** La discussion s'arrête pour les deux dans le même calcul (#249, critère 2). */
  private releasePartner({ partnerId }: Trip): void {
    const { now } = this.input;
    const partner = partnerId === undefined ? undefined : this.trips.get(partnerId);
    if (!partner || partner.recalled || isReturning(partner, now)) return;
    const home = headHome(partner, now, WALK_SPEED);
    if (home) this.trips.set(partner.agentId, home);
    else this.cancel(partner.agentId);
  }

  /** Pause annulée avant d'avoir quitté sa chaise. */
  private cancel(id: string): void {
    this.trips.delete(id);
    if (this.clock(id).freeSince !== null) {
      this.setClock(id, { nextBreakAt: this.input.now + RETRY_MS });
    }
  }

  /** Plus petite distance à tous les autres agents en pause, dans l'intervalle donné. */
  private clearance(trip: Trip, until?: number, ignored?: string): number {
    let closest = Infinity;
    for (const other of this.trips.values()) {
      if (other.agentId === trip.agentId || other.agentId === ignored) continue;
      closest = Math.min(closest, closestApproach(trip, other, this.input.now, until));
    }
    return closest;
  }

  /**
   * Après une interruption, les trajets prévus ne sont plus garantis sans croisement : celui qui n'a
   * pas été rappelé cède le passage (il attend, rentre plus tôt ou retourne à sa place).
   */
  private resolveCrossings(): void {
    for (let round = 0; round < MAX_RESOLUTION_ROUNDS; round += 1) {
      const crossing = this.findCrossing();
      if (!crossing) return;
      const [a, b] = crossing;
      // Un agent rappelé n'attend qu'en dernier recours : quand l'autre l'est aussi.
      const yielding = !a.recalled ? a : !b.recalled ? b : round % 2 === 0 ? b : a;
      this.giveWay(yielding);
    }
  }

  private findCrossing(): [Trip, Trip] | null {
    const all = [...this.trips.values()];
    for (let i = 0; i < all.length; i += 1) {
      for (let j = i + 1; j < all.length; j += 1) {
        if (closestApproach(all[i]!, all[j]!, this.input.now) < SEPARATION) {
          return [all[i]!, all[j]!];
        }
      }
    }
    return null;
  }

  private giveWay(trip: Trip): void {
    if (progressAt(trip, this.input.now) <= 0) {
      this.cancel(trip.agentId);
      return;
    }
    let best = trip;
    let bestClearance = -Infinity;
    for (const candidate of this.detours(trip)) {
      const clearance = this.clearance(candidate);
      if (clearance > bestClearance) {
        best = candidate;
        bestClearance = clearance;
      }
      if (clearance >= SEPARATION) break;
    }
    this.trips.set(trip.agentId, best);
  }

  /** Façons de céder le passage, de la plus discrète à la plus visible. */
  private *detours(trip: Trip): Generator<Trip> {
    const { now } = this.input;
    const s = progressAt(trip, now);
    const { length } = trip.place.path;
    const speed = trip.recalled ? HURRY_SPEED : WALK_SPEED;
    const upcoming = trip.keys.filter((key) => key.t > now);
    for (let wait = OFFSET_STEP_MS; wait <= MAX_OFFSET_MS; wait += OFFSET_STEP_MS) {
      // Il reste où il est, puis reprend ce qu'il faisait.
      yield withKeys(trip, [
        { t: now, s },
        ...(directionAt(trip, now) === 0 ? [] : [{ t: now + wait, s }]),
        ...upcoming.map((key) => ({ t: key.t + wait, s: key.s })),
      ]);
    }
    yield headHome(trip, now, HURRY_SPEED)!;
    for (let wait = OFFSET_STEP_MS; wait <= MAX_OFFSET_MS; wait += OFFSET_STEP_MS) {
      const arriveAt = now + (length - s) / HURRY_SPEED;
      const keys: TripKey[] = [
        { t: now, s },
        { t: arriveAt, s: length },
        { t: arriveAt + wait, s: length },
        { t: arriveAt + wait + length / speed, s: 0 },
      ];
      yield withKeys(trip, keys);
    }
  }

  /** Agents en pause qui comptent dans les plafonds : un agent rappelé a déjà libéré sa place. */
  private breaksIn(roomId?: string): number {
    return this.input.world.agents.filter(
      ({ id, roomId: home }) =>
        (roomId === undefined || home === roomId) &&
        this.trips.has(id) &&
        !this.trips.get(id)!.recalled,
    ).length;
  }

  private hasRoomFor(people: number, roomId: string): boolean {
    return (
      this.breaksIn() + people <= MAX_BREAKS_SCENE &&
      this.breaksIn(roomId) + people <= maxBreaksInRoom(this.input.world.seatsOf(roomId))
    );
  }

  private isSeated(id: string): boolean {
    return !this.trips.has(id) && !this.stretches.has(id);
  }

  private startBreaks(): void {
    const { world, now } = this.input;
    const due = world.agents
      .filter(({ id }) => this.clock(id).nextBreakAt <= now)
      .sort((a, b) => this.clock(a.id).nextBreakAt - this.clock(b.id).nextBreakAt);
    for (const { id, roomId } of due) {
      // Parti entre-temps avec un collègue : son prochain départ est fixé à son retour.
      if (this.trips.has(id)) continue;
      const left =
        this.isSeated(id) &&
        this.hasRoomFor(1, roomId) &&
        (this.startChat(id, roomId) || this.startSoloBreak(id));
      this.setClock(id, { nextBreakAt: left ? Infinity : now + RETRY_MS });
    }
  }

  private availablePlaces(id: string): BreakPlace[] {
    const taken = new Set([...this.trips.values()].map((trip) => trip.place.id));
    return this.input.world.placesOf(id).filter((place) => !taken.has(place.id));
  }

  private startSoloBreak(id: string): boolean {
    const { now, random } = this.input;
    const stayMs = between(BREAK_DURATION_MS, random);
    for (const place of this.availablePlaces(id)) {
      const trip = planTrip(id, place, { departAt: now, stayMs });
      if (this.clearance(trip) < SEPARATION) continue;
      this.trips.set(id, trip);
      return true;
    }
    return false;
  }

  /** Un collègue libre de la même pièce, assis, et dont le délai entre deux pauses est écoulé. */
  private chatPartners(id: string, roomId: string): string[] {
    const { world, now } = this.input;
    return world.agents
      .filter(({ id: other, roomId: home }) => {
        const { freeSince, lastBreakEnd, lastBreakWasChat } = this.clock(other);
        return (
          other !== id &&
          home === roomId &&
          this.isSeated(other) &&
          freeSince !== null &&
          now - freeSince >= MIN_FREE_BEFORE_BREAK_MS &&
          !lastBreakWasChat &&
          (lastBreakEnd === null || now - lastBreakEnd >= BREAK_INTERVAL_MS[0])
        );
      })
      .map((agent) => agent.id);
  }

  /** Discussion près du coin café (#249) : deux places réservées, départs et retours décalés. */
  private startChat(id: string, roomId: string): boolean {
    const { random } = this.input;
    if (this.clock(id).lastBreakWasChat || !this.hasRoomFor(PEOPLE_IN_CHAT, roomId)) return false;
    const partners = this.chatPartners(id, roomId);
    if (partners.length === 0 || random() >= CHAT_SHARE) return false;
    const partnerId = partners[Math.floor(random() * partners.length)]!;
    const stayMs = between(BREAK_DURATION_MS, random);
    const coffee = (agentId: string) =>
      this.availablePlaces(agentId).filter((place) => place.kind === "coffee");
    for (const mine of coffee(id)) {
      for (const theirs of coffee(partnerId)) {
        if (mine.id === theirs.id) continue;
        const pair = this.planChat(
          { id, place: facing(mine, theirs) },
          { id: partnerId, place: facing(theirs, mine) },
          stayMs,
        );
        if (!pair) continue;
        for (const trip of pair) {
          this.trips.set(trip.agentId, trip);
          this.setClock(trip.agentId, { nextBreakAt: Infinity });
        }
        return true;
      }
    }
    return false;
  }

  private planChat(
    first: { id: string; place: BreakPlace },
    second: { id: string; place: BreakPlace },
    stayMs: number,
  ): [Trip, Trip] | null {
    const { now } = this.input;
    const walkOf = ({ place }: { place: BreakPlace }) => place.path.length / WALK_SPEED;
    const tripOf = (
      who: { id: string; place: BreakPlace },
      other: string,
      departAt: number,
      leaveAt: number,
    ): Trip => ({
      ...planTrip(who.id, who.place, { departAt, stayMs: leaveAt - departAt - walkOf(who) }),
      kind: "chat",
      partnerId: other,
    });
    const isClear = (a: Trip, b: Trip, until?: number) =>
      closestApproach(a, b, now, until) >= SEPARATION &&
      this.clearance(a, until) >= SEPARATION &&
      this.clearance(b, until) >= SEPARATION;
    for (let wait = 0; wait <= MAX_OFFSET_MS; wait += OFFSET_STEP_MS) {
      const together = Math.max(now + walkOf(first), now + wait + walkOf(second));
      const apart = together + stayMs;
      const pairLeaving = (delay: number): [Trip, Trip] => [
        tripOf(first, second.id, now, apart + delay),
        tripOf(second, first.id, now + wait, apart),
      ];
      if (!isClear(...pairLeaving(0), apart)) continue;
      for (let delay = 0; delay <= MAX_OFFSET_MS; delay += OFFSET_STEP_MS) {
        const pair = pairLeaving(delay);
        if (isClear(...pair)) return pair;
      }
      return null;
    }
    return null;
  }

  private startStretches(): void {
    const { world, now, random } = this.input;
    for (const { id } of world.agents) {
      if (this.clock(id).nextStretchAt > now) continue;
      if (this.trips.has(id)) {
        this.setClock(id, { nextStretchAt: now + between(STRETCH_INTERVAL_MS, random) });
      } else if (!this.stretches.has(id)) {
        this.stretches.set(id, now + between(STRETCH_DURATION_MS, random));
        this.setClock(id, { nextStretchAt: Infinity });
      }
    }
  }
}

/**
 * Planificateur d'ambiance (#247) : l'état suivant à l'instant `now`. Fonction pure (horloge et aléa
 * injectés) : éligibilité, fréquence, plafonds, réservation des places, retours immédiats et
 * croisements y sont décidés ; la scène ne fait que dessiner le résultat.
 */
export const stepAmbiance = (state: AmbianceState, input: AmbianceInput): AmbianceState =>
  new Step(state, input).run();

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
