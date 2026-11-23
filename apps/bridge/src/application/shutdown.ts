import type { SessionPool } from "../domain/sessions/session-pool";
import type { InterruptAgent } from "./interrupt-agent";
import type { Scheduler } from "./ports/scheduler";
import type { SessionRuns } from "./session-runs";

/**
 * Arrêt du bridge : interrompt toutes les sessions et attend la fin des boucles de lecture, au plus
 * `timeoutMs` (un sous-processus récalcitrant ne doit pas bloquer l'arrêt). Les nouvelles
 * affectations sont refusées dès l'appel.
 */
export class Shutdown {
  constructor(
    private readonly pool: SessionPool,
    private readonly runs: SessionRuns,
    private readonly interrupt: InterruptAgent,
    private readonly scheduler: Scheduler,
  ) {}

  async execute(timeoutMs = 5000): Promise<void> {
    this.pool.beginClosing();
    for (const session of this.pool.activeSessions()) this.interrupt.execute(session.agentId);
    let cancelTimeout = () => {};
    const timeout = new Promise<void>((resolve) => {
      cancelTimeout = this.scheduler.schedule(timeoutMs, resolve);
    });
    try {
      await Promise.race([Promise.allSettled(this.runs.all()), timeout]);
    } finally {
      cancelTimeout();
    }
  }
}
