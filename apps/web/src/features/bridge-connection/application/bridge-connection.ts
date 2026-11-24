import { HEARTBEAT_TIMEOUT_MS } from "@open-space/shared/domain";
import { computeBackoff } from "../domain/backoff";
import type { BridgeCommand } from "../domain/commands";
import {
  INITIAL_BRIDGE_STATE,
  applyClose,
  applySignal,
  markDisconnected,
  startConnecting,
  type BridgeState,
} from "../domain/connection-state";
import type { BridgeTransport, Clock, Random, Scheduler, TransportHandle } from "./ports";

export interface BridgeConnectionDeps {
  transport: BridgeTransport;
  scheduler: Scheduler;
  clock: Clock;
  random: Random;
}

type Listener = (state: BridgeState) => void;

/**
 * Session de connexion au bridge : ouverture, authentification, chien de garde, reconnexion avec
 * backoff. Les règles (transitions, refus fatal, délais) sont dans le domaine ; ici l'orchestration.
 */
export class BridgeConnection {
  private current: BridgeState = INITIAL_BRIDGE_STATE;
  private handle: TransportHandle | null = null;
  private cancelReconnect: (() => void) | null = null;
  private cancelWatchdog: (() => void) | null = null;
  private url = "";
  private token = "";
  private active = false;
  private stopped = false;
  private readonly listeners = new Set<Listener>();

  constructor(private readonly deps: BridgeConnectionDeps) {}

  get state(): BridgeState {
    return this.current;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Ouvre la connexion (en remplaçant la précédente) ; repart d'un état neuf. */
  start(url: string, token: string): void {
    this.url = url;
    this.token = token;
    this.active = true;
    this.stopped = false;
    this.clearTimers();
    this.release(undefined);
    this.current = INITIAL_BRIDGE_STATE;
    this.open();
  }

  /** Ferme définitivement la connexion (pas de reconnexion) et revient à l'état inactif. */
  stop(): void {
    if (!this.active) return;
    this.active = false;
    this.stopped = true;
    this.clearTimers();
    this.release(1000);
    this.emit(INITIAL_BRIDGE_STATE);
  }

  /** Envoie une commande ; `false` si la session n'est pas authentifiée. */
  send(command: BridgeCommand): boolean {
    if (!this.handle || this.current.status !== "connected") return false;
    this.handle.send(command);
    return true;
  }

  private emit(next: BridgeState): void {
    this.current = next;
    for (const listener of [...this.listeners]) listener(next);
  }

  private open(): void {
    if (this.stopped) return;
    this.cancelReconnect = null;
    this.emit(startConnecting(this.current));
    let handle: TransportHandle | null = null;
    // Les callbacks d'une ancienne connexion (remplacée, fermée) sont ignorés.
    const isCurrent = () => handle !== null && this.handle === handle;
    try {
      handle = this.deps.transport.open(this.url, {
        onOpen: () => {
          if (!isCurrent()) return;
          this.armWatchdog();
          handle!.send({ type: "Authenticate", token: this.token });
        },
        onActivity: () => {
          if (isCurrent()) this.armWatchdog();
        },
        onSignal: (signal) => {
          if (isCurrent()) this.emit(applySignal(this.current, signal, this.deps.clock.now()));
        },
        onClose: (code) => {
          if (isCurrent()) this.onClosed(code);
        },
      });
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.handle = handle;
  }

  private onClosed(code: number): void {
    this.handle = null;
    this.clearWatchdog();
    const delay = this.backoff();
    const next = applyClose(this.current, code);
    this.emit(next);
    if (next.status === "rejected") {
      this.stopped = true;
      return;
    }
    if (!this.stopped)
      this.cancelReconnect = this.deps.scheduler.schedule(delay, () => this.open());
  }

  private scheduleReconnect(): void {
    const delay = this.backoff();
    this.emit(markDisconnected(this.current));
    this.cancelReconnect = this.deps.scheduler.schedule(delay, () => this.open());
  }

  private backoff(): number {
    return computeBackoff(this.current.attempt, () => this.deps.random.next());
  }

  private armWatchdog(): void {
    this.clearWatchdog();
    this.cancelWatchdog = this.deps.scheduler.schedule(HEARTBEAT_TIMEOUT_MS, () => {
      // Aucun message depuis trop longtemps : connexion morte.
      this.release(undefined);
      if (!this.stopped) this.scheduleReconnect();
    });
  }

  private clearWatchdog(): void {
    this.cancelWatchdog?.();
    this.cancelWatchdog = null;
  }

  private clearTimers(): void {
    this.cancelReconnect?.();
    this.cancelReconnect = null;
    this.clearWatchdog();
  }

  /** Abandonne la connexion courante en la fermant ; l'échec de fermeture est sans importance. */
  private release(code: number | undefined): void {
    const handle = this.handle;
    this.handle = null;
    if (!handle) return;
    try {
      handle.close(code);
    } catch {
      // déjà fermée
    }
  }
}
