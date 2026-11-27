import type { Scheduler } from "../../application/task-execution";

/** Minuteries du navigateur. */
export class BrowserScheduler implements Scheduler {
  schedule(delayMs: number, task: () => void): () => void {
    const timer = setTimeout(task, delayMs);
    return () => clearTimeout(timer);
  }
}
