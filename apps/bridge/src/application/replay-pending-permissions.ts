import { activityChanged } from "../domain/sessions/events";
import type { PermissionRequest } from "../domain/permissions/permission-request";
import type { PendingPermissionDesk } from "./pending-permission-desk";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";

/**
 * Réémet les demandes en attente à une destination donnée (une connexion qui vient de
 * s'authentifier) : d'abord un statut `waiting_permission` par agent (dernière demande), puis les
 * demandes elles-mêmes.
 */
export class ReplayPendingPermissions {
  constructor(private readonly desk: PendingPermissionDesk) {}

  execute(to: DomainEventPublisher): void {
    const requests = this.desk.requests();
    const lastPerAgent = new Map<string, PermissionRequest>();
    for (const request of requests) lastPerAgent.set(request.agentId, request);
    for (const request of lastPerAgent.values()) {
      to.publish({
        ...activityChanged(request, "waiting_permission"),
        waitingFor: { tool: request.tool, input: request.input },
      });
    }
    for (const request of requests) {
      to.publish({
        kind: "PermissionRequested",
        requestId: request.requestId,
        agentId: request.agentId,
        taskId: request.taskId,
        toolUseId: request.toolUseId,
        tool: request.tool,
        input: request.input,
        ...(request.decisionReason === undefined ? {} : { decisionReason: request.decisionReason }),
        expiresAt: request.expiresAt,
      });
    }
  }
}
