import type { Id } from "@open-space/shared/domain";

/**
 * Cadence des images envoyées à chaque connexion qui regarde : au plus `maxPerSecond` images par
 * seconde et par connexion. Une image qui arrive trop tôt est sautée (jamais mise en file) ; une
 * image sautée ne décale pas la suivante.
 */
export class FrameCadence {
  private readonly lastSent = new Map<Id, number>();
  private readonly minIntervalMs: number;

  constructor(maxPerSecond: number) {
    this.minIntervalMs = 1_000 / maxPerSecond;
  }

  /** Une image peut-elle partir vers cette connexion à l'instant `now` (ms) ? Si oui, elle est comptée. */
  admit(watcherId: Id, now: number): boolean {
    const last = this.lastSent.get(watcherId);
    if (last !== undefined && now - last < this.minIntervalMs) return false;
    this.lastSent.set(watcherId, now);
    return true;
  }

  /** La connexion ne regarde plus : sa prochaine image partira sans attente. */
  forget(watcherId: Id): void {
    this.lastSent.delete(watcherId);
  }
}
