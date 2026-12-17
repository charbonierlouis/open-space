import type { AgentAction, Id } from "@open-space/shared/domain";

/** Action demandée par un agent à l'organisation, à relayer aux onglets (#212). */
export interface AgentActionRequested {
  kind: "AgentActionRequested";
  requestId: Id;
  /** Tâche source, sa tentative et l'agent qui demande. */
  taskId: Id;
  attemptId: Id;
  agentId: Id;
  action: AgentAction;
}

export type OrganisationEvent = AgentActionRequested;
