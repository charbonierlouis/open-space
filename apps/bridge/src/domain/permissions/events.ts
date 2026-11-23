import type { Id, PermissionOutcome } from "@open-space/shared/domain";

// Événements de domaine du contexte « Permissions ».

export interface PermissionRequested {
  kind: "PermissionRequested";
  requestId: Id;
  agentId: Id;
  taskId: Id;
  toolUseId: string;
  tool: string;
  /** Entrée intégrale de l'outil. */
  input: Record<string, unknown>;
  decisionReason?: string;
  expiresAt: number;
}

export interface PermissionResolved {
  kind: "PermissionResolved";
  requestId: Id;
  agentId: Id;
  taskId: Id;
  outcome: PermissionOutcome;
}

export type PermissionEvent = PermissionRequested | PermissionResolved;
