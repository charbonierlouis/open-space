import type { AgentActivity, Id } from "@open-space/shared/domain";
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
  private lastActivity: AgentActivity = "thinking";
  private lastDetail: string | undefined;

  private constructor(
    readonly taskId: Id,
    readonly attemptId: Id,
    readonly spec: SessionSpec,
  ) {}

  /** Réservé au pool : crée la session et la capacité de la terminer (aucune méthode publique). */
  static open(taskId: Id, attemptId: Id, spec: SessionSpec): OpenedSession {
    const session = new AgentSession(taskId, attemptId, spec);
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

  /** Dernière activité de la session (`thinking` au démarrage). */
  get activity(): AgentActivity {
    return this.lastActivity;
  }

  /** Détail de la dernière activité, intégral (la coupe de transport relève de l'adapter). */
  get activityDetail(): string | undefined {
    return this.lastDetail;
  }

  /** Retient la dernière activité annoncée ; un changement sans détail efface l'ancien. */
  noteActivity(activity: AgentActivity, detail?: string): void {
    this.lastActivity = activity;
    this.lastDetail = detail;
  }

  get finished(): boolean {
    return this.done;
  }
}
