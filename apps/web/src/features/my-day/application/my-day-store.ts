import { startOfPreviousDay } from "../domain/day";
import { summariseDay, type DaySummary } from "../domain/day-summary";
import type { ActivityHistory } from "./ports";

export interface MyDayState {
  /** `loading` : première lecture ; `unavailable` : la dernière lecture a échoué (les chiffres connus restent). */
  readonly status: "loading" | "ready" | "unavailable";
  readonly summary: DaySummary | null;
  /** Le journal est trop long pour être lu en entier : les chiffres sont partiels. */
  readonly partial: boolean;
  /** Tâches finies vues en plus depuis la première lecture : chaque hausse déclenche un « +1 » bref. */
  readonly celebrations: number;
}

/**
 * Magasin observable de « Ma journée » : relit le journal d'activité à la demande (pas d'interrogation
 * en continu) et en tire le résumé. Une demande reçue pendant une lecture provoque une seule relance.
 */
export class MyDayStore {
  private state: MyDayState = {
    status: "loading",
    summary: null,
    partial: false,
    celebrations: 0,
  };
  private readonly listeners = new Set<() => void>();
  private running: Promise<void> | null = null;
  private again: { now: number; running: readonly string[] } | null = null;

  constructor(private readonly history: ActivityHistory) {}

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getState(): MyDayState {
    return this.state;
  }

  /** Relit le journal ; `runningTaskIds` : tâches dont une session tourne (leur démarrage compte jusqu'à `now`). */
  refresh(now: number, runningTaskIds: readonly string[]): Promise<void> {
    if (this.running) {
      this.again = { now, running: runningTaskIds };
      return this.running;
    }
    this.running = this.loop(now, runningTaskIds).finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async loop(now: number, running: readonly string[]): Promise<void> {
    let next: { now: number; running: readonly string[] } | null = { now, running };
    while (next) {
      this.again = null;
      await this.once(next.now, next.running);
      next = this.again;
    }
  }

  private async once(now: number, running: readonly string[]): Promise<void> {
    const read = await this.history.since(startOfPreviousDay(now)).catch(() => null);
    if (read === null) {
      this.publish({ ...this.state, status: "unavailable" });
      return;
    }
    const summary = summariseDay(read.records, now, running);
    const previous = this.state.summary;
    const gained = previous ? Math.max(0, summary.finishedToday - previous.finishedToday) : 0;
    this.publish({
      status: "ready",
      summary,
      partial: read.truncated,
      celebrations: this.state.celebrations + gained,
    });
  }

  private publish(next: MyDayState): void {
    this.state = next;
    for (const listener of [...this.listeners]) listener();
  }
}
