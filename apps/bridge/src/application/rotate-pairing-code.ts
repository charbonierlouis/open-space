import type { PairingCodeVerdict, PairingDesk } from "../domain/connection/pairing-desk";
import type { Clock } from "./ports/clock";
import type { PairingCodeDisplay } from "./ports/pairing-code-display";
import type { PairingSecrets } from "./ports/pairing-secrets";
import type { Scheduler } from "./ports/scheduler";

export interface RotatePairingCodeDeps {
  desk: PairingDesk;
  secrets: PairingSecrets;
  display: PairingCodeDisplay;
  clock: Clock;
  scheduler: Scheduler;
}

/**
 * Renouvelle le code d'appairage : au démarrage, à l'expiration, après un appairage réussi et à la
 * fin d'un verrouillage. Un seul code valable à la fois : chaque rotation annule la minuterie
 * précédente. Pendant un verrouillage, annonce la durée (une fois) et reprend à sa fin.
 */
export class RotatePairingCode {
  private cancelTimer: (() => void) | null = null;
  private lockAnnounced = false;
  private stopped = false;

  constructor(private readonly deps: RotatePairingCodeDeps) {}

  /** Émet et affiche le premier code. */
  start(): void {
    this.rotate();
  }

  /** À appeler après chaque essai d'appairage compté par le guichet. */
  afterAttempt(verdict: PairingCodeVerdict): void {
    if (this.stopped) return;
    if (verdict === "paired") {
      this.rotate();
      return;
    }
    if (!this.lockAnnounced && this.deps.desk.lockedUntil(this.deps.clock.now()) !== null) {
      this.rotate();
    }
  }

  /** Arrête la rotation : minuterie annulée, plus aucun code émis ni affiché. Irréversible. */
  stop(): void {
    this.stopped = true;
    this.cancelTimer?.();
    this.cancelTimer = null;
  }

  private rotate(): void {
    if (this.stopped) return;
    const { desk, secrets, display, clock, scheduler } = this.deps;
    this.cancelTimer?.();
    const now = clock.now();
    // Pendant un verrouillage, aucun code n'est tiré : on attend sa fin.
    const lockedUntil = desk.lockedUntil(now);
    if (lockedUntil !== null) {
      // Une minuterie peut se déclencher ~1 ms avant la fin : on reprogramme sans ré-annoncer.
      if (!this.lockAnnounced) display.showLocked(lockedUntil);
      this.lockAnnounced = true;
      this.cancelTimer = scheduler.schedule(lockedUntil - now, () => this.rotate());
      return;
    }
    const issued = desk.issue(secrets.generatePairingCode(), now);
    if ("lockedUntil" in issued) return; // inatteignable : le verrouillage est traité plus haut
    this.lockAnnounced = false;
    display.show(issued);
    this.cancelTimer = scheduler.schedule(issued.expiresAt - now, () => this.rotate());
  }
}
