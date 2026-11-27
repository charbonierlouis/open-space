import type { Scheduler } from "../application/ports/scheduler";

interface Scheduled {
  delayMs: number;
  task: () => void;
  cancelled: boolean;
}

/** Minuteries déclenchées à la main : `fireAll()` exécute les tâches non annulées armées à cet instant. */
export class ManualScheduler implements Scheduler {
  readonly scheduled: Scheduled[] = [];

  schedule(delayMs: number, task: () => void): () => void {
    const entry: Scheduled = { delayMs, task, cancelled: false };
    this.scheduled.push(entry);
    return () => {
      entry.cancelled = true;
    };
  }

  /** Délais des minuteries encore actives. */
  get pendingDelays(): number[] {
    return this.scheduled.filter((s) => !s.cancelled).map((s) => s.delayMs);
  }

  fireAll(): void {
    // Copie : une tâche peut en reprogrammer une autre, qui n'est exécutée qu'au prochain appel.
    for (const entry of [...this.scheduled]) {
      if (entry.cancelled) continue;
      entry.cancelled = true;
      entry.task();
    }
  }
}
