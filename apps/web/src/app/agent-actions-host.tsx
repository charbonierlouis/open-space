"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useSharedBridgeConnection } from "@/features/bridge-connection/ui/bridge-connection-provider";
import { composeAgentActions } from "@/features/organisation/ui/compose-agent-actions";
import { useOrganisationSession } from "@/features/organisation/ui/organisation-provider";
import { workflowsChanged } from "@/features/organisation/ui/workflows-changed";
import { useLiveWork } from "./live-work-provider";

/**
 * Relais vers la réaction du moment (relire les tâches, répartir) : le cas d'usage est composé une fois,
 * la réaction change avec les fournisseurs sans le recomposer.
 */
class TaskCreatedRelay {
  private handler: () => void = () => {};
  set(handler: () => void): void {
    this.handler = handler;
  }
  readonly run = (): void => this.handler();
}

/**
 * Composition : répond aux actions d'organisation des agents (`agent.action`, #212) tant que le site est
 * ouvert. Quand un workflow vient d'être créé par un agent, relit la liste des workflows. Quand une tâche vient d'être créée ou lancée dans un workflow par un agent, relit les tâches et demande une répartition
 * (comme pour une tâche proposée par le CEO). Doit être placé sous `LiveWorkProvider`,
 * `OrganisationProvider` et `BridgeConnectionProvider`.
 */
export function AgentActionsHost({ children }: { children: ReactNode }) {
  const { channel } = useSharedBridgeConnection();
  const session = useOrganisationSession();
  const { requestDispatch } = useLiveWork();
  const [created] = useState(() => new TaskCreatedRelay());
  useEffect(
    () =>
      created.set(() => {
        void session.refresh();
        requestDispatch();
      }),
    [created, session, requestDispatch],
  );
  const answer = useMemo(
    () =>
      composeAgentActions(channel, {
        onTaskCreated: created.run,
        onWorkflowCreated: () => workflowsChanged.notify(),
      }),
    [channel, created],
  );
  useEffect(() => answer.start(), [answer]);
  return children;
}
