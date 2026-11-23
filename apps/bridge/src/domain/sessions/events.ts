import type {
  AgentActivity,
  Id,
  TaskFailureReason,
  TaskRejectionReason,
  TaskUsage,
} from "@open-space/shared/domain";

// Événements de domaine du contexte « Sessions d'agents » : faits métier, sans contrainte de
// transport (texte et entrées intégraux ; la troncature relève de l'adapter).

export interface TaskStarted {
  kind: "TaskStarted";
  taskId: Id;
  agentId: Id;
}

export interface TaskRejected {
  kind: "TaskRejected";
  taskId: Id;
  agentId: Id;
  reason: TaskRejectionReason;
  message: string;
}

export interface TaskCompleted {
  kind: "TaskCompleted";
  taskId: Id;
  agentId: Id;
  result: string;
  usage: TaskUsage;
}

export interface TaskFailed {
  kind: "TaskFailed";
  taskId: Id;
  agentId: Id;
  reason: TaskFailureReason;
  message: string;
  usage?: TaskUsage;
}

export interface AgentActivityChanged {
  kind: "AgentActivityChanged";
  agentId: Id;
  taskId?: Id;
  activity: AgentActivity;
  detail?: string;
  /** `waiting_permission` : l'appel d'outil en attente (l'adapter en tire le texte affiché). */
  waitingFor?: { tool: string; input: Record<string, unknown> };
}

export interface AgentSpoke {
  kind: "AgentSpoke";
  agentId: Id;
  taskId: Id;
  text: string;
}

export interface ToolUsed {
  kind: "ToolUsed";
  agentId: Id;
  taskId: Id;
  toolUseId: string;
  tool: string;
  input: unknown;
}

export interface ToolResultReceived {
  kind: "ToolResultReceived";
  agentId: Id;
  taskId: Id;
  toolUseId: string;
  isError: boolean;
  content: string;
}

/** Interruption demandée pour un agent qui n'a aucune tâche en cours. */
export interface InterruptRejected {
  kind: "InterruptRejected";
  agentId: Id;
}

export type SessionEvent =
  | TaskStarted
  | TaskRejected
  | TaskCompleted
  | TaskFailed
  | AgentActivityChanged
  | AgentSpoke
  | ToolUsed
  | ToolResultReceived
  | InterruptRejected;

/** Changement d'activité d'une tâche ; `detail` n'est présent que s'il est renseigné. */
export function activityChanged(
  task: { agentId: Id; taskId: Id },
  activity: AgentActivity,
  detail?: string,
): AgentActivityChanged {
  return {
    kind: "AgentActivityChanged",
    agentId: task.agentId,
    taskId: task.taskId,
    activity,
    ...(detail ? { detail } : {}),
  };
}
