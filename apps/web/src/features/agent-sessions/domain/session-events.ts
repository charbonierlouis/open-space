import type {
  AgentActivity,
  BrowserActionKind,
  BrowserActionOutcome,
  BrowserSensitiveReason,
  BrowserSessionState,
  Id,
  PermissionOutcome,
  TaskControlRejectionReason,
  TaskMessageRejectionReason,
} from "@open-space/shared/domain";

/** Demande d'autorisation d'un agent (un outil soumis à validation), en attente de réponse. */
export interface PermissionRequest {
  readonly requestId: Id;
  readonly agentId: Id;
  readonly taskId: Id;
  readonly toolUseId: string;
  readonly tool: string;
  /** Une ligne lisible, venant du modèle : texte brut, jamais interprété. */
  readonly title: string;
  readonly detail?: string;
  /** Entrée de l'outil (chaînes tronquées) : à afficher en texte brut. */
  readonly input: unknown;
  /** Quelque chose a été omis : l'interface doit le montrer avant de laisser accepter. */
  readonly truncated: boolean;
  /** Instant (ms epoch) au-delà duquel la demande expire. */
  readonly expiresAt: number;
}

/** Session en cours d'un agent, telle que le bridge la rapporte à la connexion. */
export interface RunningSession {
  readonly agentId: Id;
  readonly taskId: Id;
  readonly attemptId?: Id;
  readonly activity: AgentActivity;
  readonly detail?: string;
}

/** Tâche en pause (#423) : aucune session ne tourne, l'agent reste à sa tâche. */
export interface PausedSession {
  readonly agentId: Id;
  readonly taskId: Id;
  readonly attemptId: Id;
}

/** Instantané des sessions à l'instant où l'ordinateur est relié. */
export interface SessionsSnapshot {
  readonly capacity: number;
  readonly running: readonly RunningSession[];
  /** Tâches en pause sur l'ordinateur (#423) ; absent : aucune. */
  readonly paused?: readonly PausedSession[];
}

/** Image du navigateur d'un agent (JPEG en base64, sans préfixe), à n'afficher que comme image. */
export interface BrowserFrame {
  readonly seq: number;
  readonly data: string;
  readonly width: number;
  readonly height: number;
  readonly url: string;
  /** Horloge du bridge (ms epoch). */
  readonly at: number;
}

/** Une action du navigateur d'un agent, telle que le journal la montre (texte de la page : brut). */
export interface BrowserAction {
  readonly actionId: Id;
  readonly kind: BrowserActionKind;
  readonly target?: string;
  readonly url: string;
  readonly outcome: BrowserActionOutcome;
  readonly sensitive?: BrowserSensitiveReason;
  readonly typedLength?: number;
  /** La demande d'autorisation (`permission.request`) liée à cette action sensible. */
  readonly requestId?: Id;
  readonly message?: string;
  /** Horloge du bridge (ms epoch). */
  readonly at: number;
}

/** Ce que les sessions des agents signalent, en termes du domaine (jamais de DTO du protocole). */
export type TaskMessageEvent = {
  readonly type: "task_message";
  readonly taskId: Id;
  readonly messageId: Id;
} & (
  | { readonly status: "sending" | "sent"; readonly agentId: Id; readonly text: string }
  | { readonly status: "read"; readonly agentId: Id }
  | { readonly status: "rejected"; readonly reason: TaskMessageRejectionReason }
);

export type SessionEvent =
  | {
      readonly type: "status";
      readonly agentId: Id;
      readonly activity: AgentActivity;
      readonly detail?: string;
      readonly taskId?: Id;
    }
  | {
      readonly type: "tool";
      readonly agentId: Id;
      readonly taskId: Id;
      readonly toolUseId: string;
      readonly tool: string;
      /** Entrée de l'outil (chaînes tronquées) : texte brut, jamais interprété. */
      readonly input?: unknown;
    }
  | { readonly type: "message"; readonly agentId: Id; readonly taskId: Id; readonly text: string }
  /** Suite d'un message de l'utilisateur à un agent en tâche (#421). */
  | TaskMessageEvent
  /** L'utilisateur vient de demander une pause ou une reprise (#423). */
  | {
      readonly type: "task_control_requested";
      readonly command: "pause" | "resume";
      readonly taskId: Id;
    }
  | ({ readonly type: "task_paused" } & PausedSession)
  | ({ readonly type: "task_resumed" } & PausedSession)
  /** L'ordinateur refuse la pause ou la reprise : l'état de la tâche est inchangé. */
  | {
      readonly type: "task_control_rejected";
      readonly command: "pause" | "resume";
      readonly taskId: Id;
      readonly reason: TaskControlRejectionReason;
    }
  /** La reprise n'est pas partie (place prise, ordinateur coupé). */
  | { readonly type: "task_resume_failed"; readonly taskId: Id; readonly message: string }
  | { readonly type: "task_started"; readonly taskId: Id; readonly attemptId: Id }
  | { readonly type: "permission_requested"; readonly request: PermissionRequest }
  | {
      readonly type: "permission_resolved";
      readonly requestId: Id;
      readonly agentId: Id;
      readonly taskId: Id;
      readonly outcome: PermissionOutcome;
    }
  | {
      readonly type: "task_finished";
      readonly agentId: Id;
      readonly taskId: Id;
      readonly outcome: "completed" | "failed";
    }
  | { readonly type: "snapshot"; readonly snapshot: SessionsSnapshot }
  | {
      readonly type: "browser_frame";
      readonly agentId: Id;
      readonly taskId: Id;
      readonly frame: BrowserFrame;
    }
  | {
      readonly type: "browser_action";
      readonly agentId: Id;
      readonly taskId: Id;
      readonly action: BrowserAction;
    }
  | {
      readonly type: "browser_state";
      readonly agentId: Id;
      readonly taskId?: Id;
      readonly state: BrowserSessionState;
      readonly url?: string;
      readonly message?: string;
    }
  /** L'ordinateur n'est plus relié : plus rien de ce qui était en direct n'est sûr. */
  | { readonly type: "unlinked" };
