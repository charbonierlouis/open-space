import type { AgentSession } from "../domain/sessions/agent-session";
import type { SessionPool } from "../domain/sessions/session-pool";
import type { LaunchedSession } from "./ports/agent-session-launcher";
import type { Id } from "@open-space/shared/domain";

/**
 * Exécutions en cours des sessions : signal d'interruption de chacune et boucle de lecture
 * (retirée à sa fin réelle, pas à l'interruption). Une session interrompue reste « en arrêt » dans
 * le pool tant que sa boucle tourne.
 */
export class SessionRuns {
  private readonly aborts = new Map<AgentSession, AbortController>();
  private readonly runs = new Set<Promise<void>>();
  private readonly bySession = new Map<AgentSession, Promise<void>>();

  private readonly launched = new Map<AgentSession, LaunchedSession>();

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

  /** Retient la session lancée par le moteur, pour lui transmettre des messages (#420). */
  attach(session: AgentSession, launched: LaunchedSession): void {
    this.launched.set(session, launched);
  }

  /** Transmet un message à l'agent ; `false` si la session ne lit plus rien. */
  send(session: AgentSession, messageId: Id, text: string): boolean {
    return this.launched.get(session)?.send(messageId, text) ?? false;
  }

  /** Interrompt le moteur au mieux, en gardant sa conversation (#422). */
  interrupt(session: AgentSession): void {
    this.launched.get(session)?.interrupt();
  }

  /** Se résout quand la boucle de la session est réellement finie. */
  settled(session: AgentSession): Promise<void> {
    return this.bySession.get(session) ?? Promise.resolve();
  }

  /** Suit la boucle de lecture de la session jusqu'à sa fin réelle. */
  track(session: AgentSession, loop: Promise<void>): void {
    const tracked = loop.finally(() => {
      this.runs.delete(tracked);
      this.bySession.delete(session);
      this.aborts.delete(session);
      this.launched.delete(session);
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
