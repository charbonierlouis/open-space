import type { Scheduler } from "@/features/bridge-connection/application/ports";

interface Entry {
  at: number;
  task: () => void;
  cancelled: boolean;
}

/** Minuteries à temps virtuel : `advance(ms)` exécute, dans l'ordre, celles qui arrivent à échéance. */
export class ManualScheduler implements Scheduler {
  private current = 0;
  private readonly entries: Entry[] = [];

  schedule(delayMs: number, task: () => void): () => void {
    const entry: Entry = { at: this.current + delayMs, task, cancelled: false };
    this.entries.push(entry);
    return () => {
      entry.cancelled = true;
    };
  }

  /** Délais restants des minuteries encore actives. */
  get pendingDelays(): number[] {
    return this.entries.filter((e) => !e.cancelled).map((e) => e.at - this.current);
  }

  advance(ms: number): void {
    const target = this.current + ms;
    for (;;) {
      const due = this.entries
        .filter((e) => !e.cancelled && e.at <= target)
        .sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      due.cancelled = true;
      this.current = due.at;
      due.task();
    }
    this.current = target;
  }
}
