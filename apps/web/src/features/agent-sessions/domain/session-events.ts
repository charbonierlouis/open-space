import type { AgentActivity, Id, PermissionOutcome } from "@open-space/shared/domain";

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
  readonly activity: AgentActivity;
  readonly detail?: string;
}

/** Instantané des sessions à l'instant où l'ordinateur est relié. */
export interface SessionsSnapshot {
  readonly capacity: number;
  readonly running: readonly RunningSession[];
}

/** Ce que les sessions des agents signalent, en termes du domaine (jamais de DTO du protocole). */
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
  /** L'ordinateur n'est plus relié : plus rien de ce qui était en direct n'est sûr. */
  | { readonly type: "unlinked" };
