import type { Scheduler } from "../application/ports";

export class BrowserScheduler implements Scheduler {
  schedule(delayMs: number, task: () => void): () => void {
    const timer = setTimeout(task, delayMs);
    return () => clearTimeout(timer);
  }
}
