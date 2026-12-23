import type { AgentLiveState, SceneStatus } from "../domain/agent-bubble";
import { stepAmbiance, type AmbianceWorld } from "../domain/ambiance-schedule";
import {
  EMPTY_AMBIANCE,
  chattingPairs,
  nextAmbianceEventAt,
  suspendAmbiance,
  type AmbianceState,
} from "../domain/ambiance-state";
import { buildAmbianceWorld, freeAgentsOf, worldKey } from "../domain/ambiance-world";
import { bodyAt } from "../domain/break-trip";
import type { FloorPlan } from "../domain/floor-plan";

/** Horloge, aléa et minuteur du navigateur, injectés (tests sans attente). */
export interface AmbianceRuntime {
  /** Millisecondes, croissantes. */
  now(): number;
  random(): number;
  /** Programme un réveil unique ; renvoie son annulation. */
  schedule(delayMs: number, run: () => void): () => void;
}

/** Bulle d'icônes d'une discussion (#249), entre les deux agents. */
export interface ChatSpot {
  readonly key: string;
  readonly x: number;
  readonly z: number;
}

export const NO_CHATS: readonly ChatSpot[] = [];
const EMPTY_WORLD: AmbianceWorld = { agents: [], seatsOf: () => 0, placesOf: () => [] };

/**
 * Fait vivre le planificateur d'ambiance (#346) : l'avance à chaque événement prévu (un seul minuteur,
 * jamais un tic régulier) et prévient la scène quand il y a quelque chose à redessiner. Aucune image
 * n'est demandée ici : la marche en demande, la scène s'en charge.
 */
export class AmbianceLife {
  private current: AmbianceState = EMPTY_AMBIANCE;
  private world: AmbianceWorld = EMPTY_WORLD;
  private key = "";
  private free: ReadonlySet<string> = new Set();
  private active = false;
  private cancel: (() => void) | null = null;
  private currentChats = NO_CHATS;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly runtime: AmbianceRuntime) {}

  get state(): AmbianceState {
    return this.current;
  }

  /** Discussions en cours : même référence tant que rien ne change. */
  get chats(): readonly ChatSpot[] {
    return this.currentChats;
  }

  now(): number {
    return this.runtime.now();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /**
   * Ce que la scène affiche. `active` : réglage activé, système d'accord et onglet visible ; sinon tout
   * le monde est rassis et plus rien n'est programmé. Un plan aux trajets différents rassoit aussi.
   */
  configure({
    plan,
    activities,
    status,
    active,
  }: {
    plan: FloorPlan;
    activities: Readonly<Record<string, AgentLiveState | undefined>>;
    /** Le reste de ce que disent les pastilles : tâches, ordinateur déconnecté. */
    status?: SceneStatus;
    active: boolean;
  }): void {
    const key = worldKey(plan);
    const moved = key !== this.key;
    if (moved) {
      this.key = key;
      this.world = buildAmbianceWorld(plan);
    }
    if (moved || !active) this.current = suspendAmbiance(this.current, this.now());
    this.active = active;
    this.free = freeAgentsOf(plan, activities, status);
    this.advance();
  }

  dispose(): void {
    this.cancel?.();
    this.cancel = null;
  }

  private readonly advance = (): void => {
    this.dispose();
    const now = this.now();
    if (this.active) {
      const { world, free, runtime } = this;
      this.current = stepAmbiance(this.current, {
        world,
        free,
        now,
        random: () => runtime.random(),
      });
      const next = nextAmbianceEventAt(this.current, now);
      if (next !== null) this.cancel = runtime.schedule(Math.ceil(next - now), this.advance);
    }
    this.updateChats(now);
    for (const listener of [...this.listeners]) listener();
  };

  private updateChats(now: number): void {
    const chats = chattingPairs(this.current, now).map(([a, b]): ChatSpot => {
      const one = bodyAt(this.current.trips.get(a)!, now);
      const other = bodyAt(this.current.trips.get(b)!, now);
      return { key: `${a}|${b}`, x: (one.x + other.x) / 2, z: (one.z + other.z) / 2 };
    });
    const same =
      chats.length === this.currentChats.length &&
      chats.every((chat, index) => chat.key === this.currentChats[index]!.key);
    if (!same) this.currentChats = chats.length === 0 ? NO_CHATS : chats;
  }
}
