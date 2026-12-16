import type { Id, PermissionOutcome } from "@open-space/shared/domain";
import type { PermissionRequest } from "../domain/permissions/permission-request";
import type { AgentSession } from "../domain/sessions/agent-session";

/** Demande en attente de réponse, avec le moyen de la résoudre (réponse, délai, annulation). */
export interface PendingPermission {
  request: PermissionRequest;
  session: AgentSession;
  /** Résolution idempotente : la première source l'emporte. */
  settle(outcome: PermissionOutcome, message?: string): void;
  /**
   * « Toujours autoriser » (#207) : relève le droit de la demande pour le reste de la session.
   * Absent = rien à relever (demande du navigateur, par exemple).
   */
  raise?: () => void;
}

/** Demandes de permission en attente, par `requestId`, dans l'ordre d'arrivée. */
export class PendingPermissionDesk {
  private readonly entries = new Map<Id, PendingPermission>();

  add(pending: PendingPermission): void {
    this.entries.set(pending.request.requestId, pending);
  }

  remove(requestId: Id): void {
    this.entries.delete(requestId);
  }

  get(requestId: Id): PendingPermission | undefined {
    return this.entries.get(requestId);
  }

  requests(): PermissionRequest[] {
    return [...this.entries.values()].map((p) => p.request);
  }

  /** `true` si au moins une demande de la session attend une réponse. */
  isWaiting(session: AgentSession): boolean {
    return [...this.entries.values()].some((p) => p.session === session);
  }

  /** Annule les demandes de la session (elle est terminée). */
  cancelAllFor(session: AgentSession): void {
    for (const pending of [...this.entries.values()]) {
      if (pending.session === session) pending.settle("cancelled");
    }
  }
}
