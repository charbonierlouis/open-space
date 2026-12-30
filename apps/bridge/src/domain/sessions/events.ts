import type {
  AgentActivity,
  Id,
  TaskControlRejectionReason,
  TaskFailureReason,
  TaskMessageRejectionReason,
  StepVerdict,
  TaskRejectionReason,
  TaskUsage,
} from "@open-space/shared/domain";
import type { ToolLinkReport } from "../tools/link-status";
import type { Deliverable } from "./deliverable-ledger";

// Événements de domaine du contexte « Sessions d'agents » : faits métier, sans contrainte de
// transport (texte et entrées intégraux ; la troncature relève de l'adapter).

export interface TaskStarted {
  kind: "TaskStarted";
  taskId: Id;
  agentId: Id;
  /** Tentative qui a démarré cette exécution, renvoyée telle quelle à l'app. */
  attemptId: Id;
  /** Outils demandés mais NON chargés, avec leur état ; absent quand tous le sont (#117). */
  unavailableTools?: ToolLinkReport[];
}

export interface TaskRejected {
  kind: "TaskRejected";
  taskId: Id;
  agentId: Id;
  /** Tentative refusée (celle de la commande). */
  attemptId: Id;
  reason: TaskRejectionReason;
  message: string;
}

export interface TaskCompleted {
  kind: "TaskCompleted";
  taskId: Id;
  agentId: Id;
  attemptId: Id;
  result: string;
  usage: TaskUsage;
  /** Présent si et seulement si l'étape est un contrôle (`check`). */
  verdict?: StepVerdict;
  /** Livrables de la tentative (#124), mesurés à la fin ; absent s'il n'y en a aucun. */
  deliverables?: Deliverable[];
  /** Vrai si des livrables ont été omis (borne par tâche atteinte). */
  deliverablesTruncated?: boolean;
}

export interface TaskFailed {
  kind: "TaskFailed";
  taskId: Id;
  agentId: Id;
  attemptId: Id;
  reason: TaskFailureReason;
  message: string;
  usage?: TaskUsage;
}

/** L'agent a posé une question à l'utilisateur (#326) : la tentative est terminée, la tâche attend. */
export interface TaskQuestionAsked {
  kind: "TaskQuestionAsked";
  taskId: Id;
  agentId: Id;
  attemptId: Id;
  question: string;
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

/** Tâche visée par un événement de pause (#422). */
export interface PausedSession {
  taskId: Id;
  agentId: Id;
  attemptId: Id;
}

/** La tâche est en pause (#422) : session arrêtée, place libre, agent toujours pris. */
export interface TaskPaused extends PausedSession {
  kind: "TaskPaused";
}

/** La tâche en pause a repris, sous la même tentative (#422). */
export interface TaskResumed extends PausedSession {
  kind: "TaskResumed";
  /** Outils demandés mais NON chargés, comme au démarrage. */
  unavailableTools?: ToolLinkReport[];
}

/** Mise en pause ou reprise refusée (#422) : répondu à l'émetteur seul, jamais publié. */
export interface TaskControlRejected {
  kind: "TaskControlRejected";
  command: "pause" | "resume";
  taskId: Id;
  attemptId: Id;
  reason: TaskControlRejectionReason;
}

/** Message de l'utilisateur ajouté à la session en cours (#420). */
export interface TaskMessageSent {
  kind: "TaskMessageSent";
  taskId: Id;
  agentId: Id;
  attemptId: Id;
  messageId: Id;
  text: string;
}

/** L'agent a lu le message (#420). */
export interface TaskMessageRead {
  kind: "TaskMessageRead";
  taskId: Id;
  agentId: Id;
  attemptId: Id;
  messageId: Id;
}

/** Message non transmis (#420) : répondu à l'émetteur seul, jamais publié. */
export interface TaskMessageRejected {
  kind: "TaskMessageRejected";
  taskId: Id;
  attemptId: Id;
  messageId: Id;
  reason: TaskMessageRejectionReason;
}

/** Interruption demandée pour un agent qui n'a aucune tâche en cours. */
export interface InterruptRejected {
  kind: "InterruptRejected";
  agentId: Id;
}

/** Session en cours, telle que vue par un instantané : sa dernière activité connue. */
export interface RunningSession {
  taskId: Id;
  agentId: Id;
  attemptId: Id;
  activity: AgentActivity;
  detail?: string;
}

/**
 * État des sessions destiné à UNE connexion qui vient de s'authentifier : sessions en cours,
 * fins récentes (de la plus ancienne à la plus récente) et capacité du bridge.
 */
export interface SessionsSnapshot {
  kind: "SessionsSnapshot";
  capacity: number;
  running: RunningSession[];
  /** Tâches en pause (#422) : aucune session ne tourne. */
  paused: PausedSession[];
  finished: Array<TaskCompleted | TaskFailed | TaskQuestionAsked>;
}

export type SessionEvent =
  | SessionsSnapshot
  | TaskStarted
  | TaskRejected
  | TaskCompleted
  | TaskFailed
  | TaskQuestionAsked
  | AgentActivityChanged
  | AgentSpoke
  | ToolUsed
  | ToolResultReceived
  | TaskPaused
  | TaskResumed
  | TaskControlRejected
  | TaskMessageSent
  | TaskMessageRead
  | TaskMessageRejected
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
