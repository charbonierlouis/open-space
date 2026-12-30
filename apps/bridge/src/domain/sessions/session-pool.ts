import type { Id, StepKind, TaskRejectionReason } from "@open-space/shared/domain";
import { AgentSession } from "./agent-session";
import type { SessionSpec } from "./session-spec";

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
  /** Capacité de terminer chaque session : détenue par le pool seul. */
  private readonly ends = new WeakMap<AgentSession, () => boolean>();
  /** Tâches en pause (#422), par agent : hors capacité, mais l'agent reste pris. */
  private readonly paused = new Map<Id, AgentSession>();
  private isClosing = false;

  constructor(private readonly limit: number) {}

  /** `true` une fois l'arrêt du bridge demandé : plus aucune affectation. */
  get closing(): boolean {
    return this.isClosing;
  }

  beginClosing(): void {
    this.isClosing = true;
  }

  /** Nombre maximal de sessions simultanées. */
  get capacity(): number {
    return this.limit;
  }

  get activeCount(): number {
    return this.active.size;
  }

  get stoppingCount(): number {
    return this.stopping.size;
  }

  get pausedCount(): number {
    return this.paused.size;
  }

  pausedSessions(): AgentSession[] {
    return [...this.paused.values()];
  }

  /** Session en pause d'une tâche, si elle en a une. */
  findPaused(taskId: Id): AgentSession | undefined {
    return this.pausedSessions().find((session) => session.taskId === taskId);
  }

  activeSessions(): AgentSession[] {
    return [...this.active.values()];
  }

  get(agentId: Id): AgentSession | undefined {
    return this.active.get(agentId);
  }

  /** Session active d'une tâche, si elle en a une. */
  findByTask(taskId: Id): AgentSession | undefined {
    return this.activeSessions().find((session) => session.taskId === taskId);
  }

  private get isFull(): boolean {
    return this.active.size + this.stopping.size >= this.limit;
  }

  /**
   * Vérifie, dans l'ordre : arrêt en cours, task_already_running, agent_busy (session active, puis
   * session interrompue pas encore arrêtée), capacity_reached. `null` si l'affectation est admise.
   */
  admit(taskId: Id, agentId: Id): AssignmentRejection | null {
    if (this.isClosing) {
      return { reason: "capacity_reached", message: "bridge en cours d'arrêt" };
    }
    if (this.findByTask(taskId)) {
      return { reason: "task_already_running", message: `la tâche ${taskId} est déjà en cours` };
    }
    if (this.findPaused(taskId)) {
      return { reason: "task_already_running", message: `la tâche ${taskId} est en pause` };
    }
    if (this.paused.has(agentId)) {
      return { reason: "agent_busy", message: `l'agent ${agentId} a une tâche en pause` };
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
    if (this.isFull) {
      return {
        reason: "capacity_reached",
        message: `limite de ${this.limit} agent(s) simultané(s) atteinte`,
      };
    }
    return null;
  }

  /**
   * Crée et enregistre la session d'une tâche. Lève une erreur (message de `admit`) si
   * l'affectation serait refusée : le pool ne peut jamais dépasser sa capacité ni héberger deux
   * sessions pour un agent ou une tâche.
   */
  start(taskId: Id, attemptId: Id, spec: SessionSpec, stepKind?: StepKind): AgentSession {
    const rejection = this.admit(taskId, spec.agentId);
    if (rejection) throw new Error(rejection.message);
    const { session, end } = AgentSession.open(taskId, attemptId, spec, stepKind);
    this.ends.set(session, end);
    this.active.set(session.agentId, session);
    return session;
  }

  /** Termine la session et libère son slot. `false` si elle était déjà terminée ou inconnue. */
  finish(session: AgentSession): boolean {
    if (!this.ends.get(session)?.()) return false;
    if (this.active.get(session.agentId) === session) this.active.delete(session.agentId);
    return true;
  }

  /**
   * Met la session, réellement arrêtée, en pause : sa place est libre, son agent reste pris. `false` si
   * elle était déjà terminée. L'ancienne session ne peut plus rien produire.
   */
  pause(session: AgentSession): boolean {
    if (!this.finish(session)) return false;
    this.paused.set(session.agentId, session);
    return true;
  }

  /** Reprend une tâche en pause avec les droits actuels de l'agent ; `null` s'il n'y a aucune place. */
  resume(paused: AgentSession, spec: SessionSpec): AgentSession | null {
    if (this.paused.get(paused.agentId) !== paused || spec.agentId !== paused.agentId) {
      throw new Error("la reprise vise une autre session en pause");
    }
    if (this.isClosing || this.isFull) return null;
    this.paused.delete(paused.agentId);
    const { session, end } = AgentSession.continue(paused, spec);
    this.ends.set(session, end);
    this.active.set(session.agentId, session);
    return session;
  }

  /** Abandonne la tâche en pause d'un agent et la rend, s'il en a une. */
  abandonPaused(agentId: Id): AgentSession | undefined {
    const session = this.paused.get(agentId);
    this.paused.delete(agentId);
    return session;
  }

  /** La session (déjà terminée) tourne encore : l'agent reste occupé et compte dans la capacité. */
  markStopping(session: AgentSession): void {
    if (!session.finished) throw new Error("seule une session terminée peut passer en arrêt");
    this.stopping.set(session.agentId, session);
  }

  /** La session est réellement arrêtée. */
  release(session: AgentSession): void {
    if (this.stopping.get(session.agentId) === session) this.stopping.delete(session.agentId);
  }
}
