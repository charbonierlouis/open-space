import type { Scheduler } from "../../application/ports/scheduler";

/** Minuteries Node. `unref` : une minuterie en attente ne doit pas empêcher le process de se terminer. */
export class NodeScheduler implements Scheduler {
  schedule(delayMs: number, task: () => void): () => void {
    const timer = setTimeout(task, delayMs);
    timer.unref();
    return () => clearTimeout(timer);
  }
}
