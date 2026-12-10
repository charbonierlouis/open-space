import type { ClaudeUsage } from "@open-space/shared/domain";
import {
  UNAVAILABLE_USAGE,
  UNKNOWN_USAGE,
  hasLimitWithoutReset,
  nextResetAt,
  observeUsage,
  resetExpiredWindows,
  usageChanged,
  type LimitReading,
} from "../domain/usage/claude-usage";
import type { Clock } from "./ports/clock";
import type { ClaudeUsageSource } from "./ports/claude-usage-source";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";
import type { Logger } from "./ports/logger";
import type { Scheduler } from "./ports/scheduler";

/** Période minimale entre deux lectures de l'API `/usage` (anti-rafale : chaque lecture lance la CLI). */
export const MIN_USAGE_REFRESH_INTERVAL_MS = 5 * 60_000;

export interface TrackClaudeUsageDeps {
  publisher: DomainEventPublisher;
  clock: Clock;
  scheduler: Scheduler;
  logger: Logger;
  /** Lecture hors tâche (API `/usage`) ; absente, seules les observations des sessions comptent. */
  source?: ClaudeUsageSource;
  /** Période minimale entre deux lectures de la source ; réglable pour les tests. */
  minRefreshIntervalMs?: number;
}

/**
 * Utilisation de l'abonnement Claude de l'ordinateur (#15) : garde le dernier état connu, le
 * diffuse à chaque changement réel, le rejoue à une connexion qui s'authentifie et diffuse la remise
 * à zéro d'une fenêtre à son échéance (une seule minuterie). Ne refuse jamais une tâche : le site
 * applique la pause. Aucune erreur n'en sort.
 */
export class TrackClaudeUsage {
  private state: ClaudeUsage = UNKNOWN_USAGE;
  private cancelTimer: (() => void) | undefined;
  private lastAttemptAt: number | undefined;
  private inFlight: Promise<void> | undefined;
  private stopped = false;
  private readonly stopSignal = new AbortController();

  constructor(private readonly deps: TrackClaudeUsageDeps) {}

  /** Dernier état connu (fenêtres échues remises à zéro). */
  get current(): ClaudeUsage {
    return resetExpiredWindows(this.state, this.deps.clock.now());
  }

  /** Intègre des limites observées par le SDK (événements d'une session ou API `/usage`). */
  observe(readings: readonly LimitReading[]): void {
    const next = observeUsage(this.state, readings, this.deps.clock.now());
    // Limite atteinte sans remise à zéro connue : rediffusée à chaque coupure (le site se remet en pause).
    this.apply(next, hasLimitWithoutReset(next) && readings.length > 0);
  }

  /** Aucune limite d'abonnement ne s'applique (clé d'API, fournisseur externe). */
  markUnavailable(): void {
    this.apply(UNAVAILABLE_USAGE);
  }

  /**
   * Rejoue l'état courant à UNE connexion (jamais au publieur global), puis relit l'utilisation
   * (période minimale respectée) : un site qui se connecte la voit sans attendre une tâche.
   */
  replayTo(connection: DomainEventPublisher): void {
    connection.publish({ kind: "ClaudeUsageChanged", usage: this.current });
    void this.refresh();
  }

  /**
   * Relit l'utilisation par la source. Un seul appel à la fois, et pas avant la période minimale
   * (`force` : après une remise à zéro). Tout échec vaut « rien appris » : journalisé sans détail
   * (le message d'une erreur du SDK pourrait contenir des données sensibles), jamais propagé.
   */
  refresh(options: { force?: boolean } = {}): Promise<void> {
    const { source, clock } = this.deps;
    if (!source || this.stopped) return Promise.resolve();
    if (this.inFlight) return this.inFlight;
    const min = this.deps.minRefreshIntervalMs ?? MIN_USAGE_REFRESH_INTERVAL_MS;
    if (
      !options.force &&
      this.lastAttemptAt !== undefined &&
      clock.now() - this.lastAttemptAt < min
    ) {
      return Promise.resolve();
    }
    this.lastAttemptAt = clock.now();
    this.inFlight = this.read(source).finally(() => {
      this.inFlight = undefined;
    });
    return this.inFlight;
  }

  /** Arrête la minuterie de remise à zéro et les lectures futures. */
  stop(): void {
    this.stopped = true;
    this.stopSignal.abort();
    this.cancelTimer?.();
    this.cancelTimer = undefined;
  }

  private async read(source: ClaudeUsageSource): Promise<void> {
    try {
      const reading = await source.read(this.stopSignal.signal);
      if (this.stopped) return;
      // « Indisponible » ne remplace jamais une utilisation déjà observée dans une session.
      if (reading.kind === "unavailable") {
        if (this.state.status !== "available") this.markUnavailable();
      } else this.observe(reading.readings);
    } catch {
      this.deps.logger.error("[claude] lecture de l'utilisation impossible : état inchangé");
    }
  }

  private apply(candidate: ClaudeUsage, force = false): void {
    if (this.stopped) return;
    const next = resetExpiredWindows(candidate, this.deps.clock.now());
    const changed = usageChanged(this.state, next);
    this.state = next;
    if (changed || force) this.deps.publisher.publish({ kind: "ClaudeUsageChanged", usage: next });
    this.arm();
  }

  /** Une seule minuterie, à la prochaine remise à zéro connue ; remplace la précédente. */
  private arm(): void {
    this.cancelTimer?.();
    this.cancelTimer = undefined;
    const at = nextResetAt(this.state);
    if (at === undefined) return;
    const delay = Math.max(0, at - this.deps.clock.now());
    this.cancelTimer = this.deps.scheduler.schedule(delay, () => this.onReset());
  }

  private onReset(): void {
    this.cancelTimer = undefined;
    const before = this.state;
    this.apply(this.state);
    // Fenêtre remise à zéro : ce que le serveur dit maintenant (hors période minimale).
    if (usageChanged(before, this.state)) void this.refresh({ force: true });
  }
}
