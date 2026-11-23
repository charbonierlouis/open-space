import type { Id } from "@open-space/shared/domain";
import type { SessionSpec } from "./session-spec";

/** Exécution d'une tâche par un agent. `finished` garantit un seul événement final par tâche. */
export class AgentSession {
  private done = false;

  constructor(
    readonly taskId: Id,
    readonly spec: SessionSpec,
  ) {}

  get agentId(): Id {
    return this.spec.agentId;
  }

  get finished(): boolean {
    return this.done;
  }

  /** Marque la session terminée. Renvoie `false` si elle l'était déjà (idempotent). */
  finish(): boolean {
    if (this.done) return false;
    this.done = true;
    return true;
  }
}
