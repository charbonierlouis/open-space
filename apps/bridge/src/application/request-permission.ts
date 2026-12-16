import { PERMISSION_TIMEOUT_MS, type PermissionOutcome } from "@open-space/shared/domain";
import {
  DENY_CANCELLED_MESSAGE,
  PermissionRequest,
  type PermissionVerdict,
} from "../domain/permissions/permission-request";
import { describeToolUse } from "../domain/sessions/activity";
import { activityChanged } from "../domain/sessions/events";
import type { AgentSession } from "../domain/sessions/agent-session";
import { announceActivity } from "./announce-activity";
import type { PendingPermissionDesk } from "./pending-permission-desk";
import type { PermissionAsk } from "./ports/agent-session-launcher";
import type { Clock } from "./ports/clock";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";
import type { IdGenerator } from "./ports/id-generator";
import type { Scheduler } from "./ports/scheduler";

/**
 * Soumet un appel d'outil à l'utilisateur : publie la demande et attend la réponse, le délai
 * `PERMISSION_TIMEOUT_MS` ou l'annulation. Ne jamais auto-approuver ici.
 */
export class RequestPermission {
  constructor(
    private readonly deps: {
      desk: PendingPermissionDesk;
      publisher: DomainEventPublisher;
      clock: Clock;
      scheduler: Scheduler;
      ids: IdGenerator;
    },
  ) {}

  /**
   * `onRequested` : appelé avec l'identifiant de la demande, JUSTE avant sa publication (le
   * navigateur le place dans son journal : entrée `awaiting_permission`). `raise` : appelé si
   * l'utilisateur répond « Toujours autoriser » (#207), avant la reprise de l'agent.
   */
  execute(
    session: AgentSession,
    ask: PermissionAsk,
    signal: AbortSignal,
    onRequested?: (requestId: string) => void,
    raise?: () => void,
  ): Promise<PermissionVerdict> {
    if (session.finished || signal.aborted) {
      return Promise.resolve({ behavior: "deny", message: DENY_CANCELLED_MESSAGE });
    }
    const { desk, publisher, clock, scheduler, ids } = this.deps;
    const { agentId, taskId } = session;
    const request = new PermissionRequest({
      requestId: ids.newRequestId(),
      agentId,
      taskId,
      toolUseId: ask.toolUseId,
      tool: ask.tool,
      input: ask.input,
      ...(ask.decisionReason === undefined ? {} : { decisionReason: ask.decisionReason }),
      expiresAt: clock.now() + PERMISSION_TIMEOUT_MS,
    });

    return new Promise<PermissionVerdict>((resolve) => {
      const onAbort = () => settle("cancelled");
      // Minuterie `unref` (adapter) : une demande en attente n'empêche pas le process de se terminer.
      const cancelTimer = scheduler.schedule(PERMISSION_TIMEOUT_MS, () => settle("timeout"));

      const settle = (outcome: PermissionOutcome, message?: string): void => {
        const resolution = request.settle(outcome, message);
        if (!resolution) return;
        cancelTimer();
        signal.removeEventListener("abort", onAbort);
        desk.remove(request.requestId);
        publisher.publish({
          kind: "PermissionResolved",
          requestId: request.requestId,
          agentId,
          taskId,
          outcome,
        });
        // Retour à l'activité d'avant, sauf si une autre demande de l'agent attend encore ou si la
        // tâche est terminée (les événements de fin donnent alors le statut final). Annulation par
        // le moteur seul (`signal`) : la tâche continue, l'agent redevient `thinking`.
        if (!session.finished && !desk.isWaiting(session)) {
          if (outcome === "allowed") {
            const { activity, detail } = describeToolUse(ask.tool, ask.input);
            announceActivity(publisher, session, activity, detail);
          } else {
            announceActivity(publisher, session, "thinking");
          }
        }
        resolve(resolution.verdict);
      };

      signal.addEventListener("abort", onAbort, { once: true });
      desk.add({ request, session, settle, ...(raise === undefined ? {} : { raise }) });
      onRequested?.(request.requestId);
      session.noteActivity("waiting_permission");
      publisher.publish({
        ...activityChanged(session, "waiting_permission"),
        waitingFor: { tool: ask.tool, input: ask.input },
      });
      publisher.publish({
        kind: "PermissionRequested",
        requestId: request.requestId,
        agentId,
        taskId,
        toolUseId: ask.toolUseId,
        tool: ask.tool,
        input: ask.input,
        ...(request.decisionReason === undefined ? {} : { decisionReason: request.decisionReason }),
        expiresAt: request.expiresAt,
      });
    });
  }
}
