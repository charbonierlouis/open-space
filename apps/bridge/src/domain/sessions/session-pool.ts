import type { Id, TaskRejectionReason } from "@open-space/shared/domain";
import type { AgentSession } from "./agent-session";

/** Refus d'une affectation : raison typée et message lisible. */
export interface AssignmentRejection {
  reason: TaskRejectionReason;
  message: string;
}

/**
 * Racine d'agrégat des sessions : sessions actives (une par agent) et agents interrompus dont la
 * session n'est pas encore arrêtée (leur sous-processus peut encore agir : l'agent reste occupé et
 * la capacité est consommée). Après une fin normale, l'agent est libre tout de suite.
 */
export class SessionPool {
  private readonly active = new Map<Id, AgentSession>();
  private readonly stopping = new Map<Id, AgentSession>();
  private isClosing = false;

  constructor(private readonly capacity: number) {}

  /** `true` une fois l'arrêt du bridge demandé : plus aucune affectation. */
  get closing(): boolean {
    return this.isClosing;
  }

  beginClosing(): void {
    this.isClosing = true;
  }

  get activeCount(): number {
    return this.active.size;
  }

  get stoppingCount(): number {
    return this.stopping.size;
  }

  activeSessions(): AgentSession[] {
    return [...this.active.values()];
  }

  get(agentId: Id): AgentSession | undefined {
    return this.active.get(agentId);
  }

  /**
   * Vérifie, dans l'ordre : arrêt en cours, task_already_running, agent_busy (session active, puis
   * session interrompue pas encore arrêtée), capacity_reached. `null` si l'affectation est admise.
   */
  admit(taskId: Id, agentId: Id): AssignmentRejection | null {
    if (this.isClosing) {
      return { reason: "capacity_reached", message: "bridge en cours d'arrêt" };
    }
    for (const session of this.active.values()) {
      if (session.taskId === taskId) {
        return {
          reason: "task_already_running",
          message: `la tâche ${taskId} est déjà en cours`,
        };
      }
    }
    if (this.active.has(agentId)) {
      return { reason: "agent_busy", message: `l'agent ${agentId} exécute déjà une tâche` };
    }
    if (this.stopping.has(agentId)) {
      return {
        reason: "agent_busy",
        message: `l'agent ${agentId} termine encore sa tâche précédente`,
      };
    }
    if (this.active.size + this.stopping.size >= this.capacity) {
      return {
        reason: "capacity_reached",
        message: `limite de ${this.capacity} agent(s) simultané(s) atteinte`,
      };
    }
    return null;
  }

  register(session: AgentSession): void {
    this.active.set(session.agentId, session);
  }

  /** Termine la session et libère son slot. `false` si elle était déjà terminée. */
  finish(session: AgentSession): boolean {
    if (!session.finish()) return false;
    if (this.active.get(session.agentId) === session) this.active.delete(session.agentId);
    return true;
  }

  /** La session (déjà terminée) tourne encore : l'agent reste occupé et compte dans la capacité. */
  markStopping(session: AgentSession): void {
    this.stopping.set(session.agentId, session);
  }

  /** La session est réellement arrêtée. */
  release(session: AgentSession): void {
    if (this.stopping.get(session.agentId) === session) this.stopping.delete(session.agentId);
  }
}
