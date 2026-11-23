import type { AgentSession } from "../domain/sessions/agent-session";
import type { SessionPool } from "../domain/sessions/session-pool";

/**
 * Exécutions en cours des sessions : signal d'interruption de chacune et boucle de lecture
 * (retirée à sa fin réelle, pas à l'interruption). Une session interrompue reste « en arrêt » dans
 * le pool tant que sa boucle tourne.
 */
export class SessionRuns {
  private readonly aborts = new Map<AgentSession, AbortController>();
  private readonly runs = new Set<Promise<void>>();
  private readonly bySession = new Map<AgentSession, Promise<void>>();

  constructor(private readonly pool: SessionPool) {}

  /** Nombre de boucles réellement actives (inclut celles interrompues pas encore arrêtées). */
  get count(): number {
    return this.runs.size;
  }

  all(): Promise<void>[] {
    return [...this.runs];
  }

  /** Prépare l'interruption de la session et renvoie son signal. */
  open(session: AgentSession): AbortSignal {
    const abort = new AbortController();
    this.aborts.set(session, abort);
    return abort.signal;
  }

  /** Suit la boucle de lecture de la session jusqu'à sa fin réelle. */
  track(session: AgentSession, loop: Promise<void>): void {
    const tracked = loop.finally(() => {
      this.runs.delete(tracked);
      this.bySession.delete(session);
      this.aborts.delete(session);
      this.pool.release(session);
    });
    this.runs.add(tracked);
    this.bySession.set(session, tracked);
  }

  isRunning(session: AgentSession): boolean {
    return this.bySession.has(session);
  }

  abort(session: AgentSession): void {
    this.aborts.get(session)?.abort();
  }
}
