import type { Id } from "@open-space/shared/domain";
import type { SessionPool } from "../domain/sessions/session-pool";
import type { FinishSession } from "./finish-session";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";
import type { SessionRuns } from "./session-runs";

/** Interrompt la tâche en cours d'un agent. */
export class InterruptAgent {
  constructor(
    private readonly pool: SessionPool,
    private readonly runs: SessionRuns,
    private readonly finish: FinishSession,
    private readonly publisher: DomainEventPublisher,
  ) {}

  execute(agentId: Id): void {
    const session = this.pool.get(agentId);
    if (!session) {
      // « Abandonner » une tâche en pause (#422) : rien ne tourne, elle finit interrompue.
      if (this.finish.abandonPaused(agentId)) return;
      this.publisher.publish({ kind: "InterruptRejected", agentId });
      return;
    }
    this.finish.interrupt(session);
    // Tant que la boucle n'est pas réellement arrêtée, l'agent reste occupé et compte dans la limite.
    if (this.runs.isRunning(session)) this.pool.markStopping(session);
    // Le moteur arrête la requête et nettoie son sous-processus.
    this.runs.abort(session);
  }
}
