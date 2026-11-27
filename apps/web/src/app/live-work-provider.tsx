"use client";

import { createContext, useContext, useEffect, useMemo, type ReactNode } from "react";
import type { Id } from "@open-space/shared/domain";
import type { JournalBoard } from "@/features/agent-sessions/domain/activity-journal";
import type { LiveBoard } from "@/features/agent-sessions/domain/live-activity";
import type { PermissionRequest } from "@/features/agent-sessions/domain/session-events";
import { composeLiveSessions } from "@/features/agent-sessions/ui/compose-live-sessions";
import { useLiveSessions } from "@/features/agent-sessions/ui/use-live-sessions";
import { useSharedBridgeConnection } from "@/features/bridge-connection/ui/bridge-connection-provider";
import { useOrganisationSession } from "@/features/organisation/ui/organisation-provider";
import type { ProjectCatalogue } from "@/features/organisation/application/project-catalogue";
import { composeProjectCatalogue } from "@/features/organisation/ui/compose-project-catalogue";
import { composeTaskExecution } from "@/features/organisation/ui/compose-task-execution";

/**
 * Le travail en direct, pour les écrans (#8 tâches, #9 permissions, #10 activité, #11 scène) :
 *  - `activities` : ce que fait chaque agent en ce moment (par `agentId`) ;
 *  - `journals` : journal borné de chaque agent (conservé à la déconnexion) ;
 *  - `permissions` : demandes d'autorisation en attente, dans l'ordre d'arrivée ;
 *  - `answerPermission` / `interrupt` : renvoient `false` si l'ordinateur n'est pas relié ;
 *  - `projectCatalogue` : les projets de l'ordinateur (formulaire « Construire une pièce ») ;
 *  - `requestDispatch()` : à appeler après un changement local des tâches (création, affectation…) ;
 *  - `linked` : l'ordinateur est relié (sinon les tâches en cours sont à signaler « ordinateur
 *    déconnecté », voir `tasksOnDisconnectedComputer`).
 */
export interface LiveWork {
  readonly linked: boolean;
  readonly activities: LiveBoard;
  readonly journals: JournalBoard;
  readonly permissions: readonly PermissionRequest[];
  readonly projectCatalogue: ProjectCatalogue;
  answerPermission: (requestId: Id, answer: { allow: boolean; message?: string }) => boolean;
  interrupt: (agentId: Id) => boolean;
  requestDispatch: () => void;
}

const LiveWorkContext = createContext<LiveWork | null>(null);

/**
 * Seul endroit qui connaît plusieurs contextes : relie le canal du bridge (`bridge-connection`) à
 * l'activité en direct (`agent-sessions`) et à l'exécution des tâches (`organisation`). Doit être
 * placé sous `OrganisationProvider` et `BridgeConnectionProvider`.
 */
export function LiveWorkProvider({ children }: { children: ReactNode }) {
  const { channel, state } = useSharedBridgeConnection();
  const session = useOrganisationSession();

  const live = useMemo(() => composeLiveSessions(channel), [channel]);
  const execution = useMemo(() => composeTaskExecution(channel, session), [channel, session]);

  const projectCatalogue = useMemo(() => composeProjectCatalogue(channel), [channel]);

  useEffect(() => execution.start(), [execution]);
  const sessions = useLiveSessions(live.sessions);

  const value = useMemo<LiveWork>(
    () => ({
      linked: state.status === "connected",
      activities: sessions.activities,
      journals: sessions.journals,
      permissions: sessions.permissions,
      projectCatalogue,
      answerPermission: (requestId, answer) => live.answerPermission.execute(requestId, answer),
      interrupt: (agentId) => live.interruptAgent.execute(agentId),
      requestDispatch: () => void execution.requestDispatch(),
    }),
    [state.status, sessions, live, execution, projectCatalogue],
  );

  return <LiveWorkContext value={value}>{children}</LiveWorkContext>;
}

export function useLiveWork(): LiveWork {
  const value = useContext(LiveWorkContext);
  if (!value) throw new Error("useLiveWork doit être utilisé sous <LiveWorkProvider>.");
  return value;
}
