import type { Id } from "@open-space/shared/domain";
import type { SessionSpec } from "./session-spec";

/** Une session créée avec la capacité de la terminer, détenue par le seul `SessionPool`. */
export interface OpenedSession {
  session: AgentSession;
  /** Termine la session. Renvoie `false` si elle l'était déjà (idempotent). */
  end: () => boolean;
}

/**
 * Exécution d'une tâche par un agent. Entité de l'agrégat `SessionPool` : elle n'est créée et ne
 * se termine que par lui (`finished` garantit un seul événement final par tâche).
 */
export class AgentSession {
  private done = false;

  private constructor(
    readonly taskId: Id,
    readonly spec: SessionSpec,
  ) {}

  /** Réservé au pool : crée la session et la capacité de la terminer (aucune méthode publique). */
  static open(taskId: Id, spec: SessionSpec): OpenedSession {
    const session = new AgentSession(taskId, spec);
    const end = () => {
      if (session.done) return false;
      session.done = true;
      return true;
    };
    return { session, end };
  }

  get agentId(): Id {
    return this.spec.agentId;
  }

  get finished(): boolean {
    return this.done;
  }
}
