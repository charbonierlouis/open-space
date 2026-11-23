import type { TaskFailureReason, TaskUsage } from "@open-space/shared/domain";

/** Ce que dit l'agent. */
export interface AgentText {
  kind: "text";
  text: string;
}

/** Appel d'outil de l'agent (entrée intégrale). */
export interface ToolUse {
  kind: "tool_use";
  toolUseId: string;
  tool: string;
  input: unknown;
}

export interface ToolResult {
  toolUseId: string;
  isError: boolean;
  content: string;
}

/** Résultats d'outils livrés ensemble (un même tour) : l'agent redevient actif une fois pour tous. */
export interface ToolResults {
  kind: "tool_results";
  results: ToolResult[];
}

/** Résultat final : la tâche est terminée avec succès. */
export interface SessionCompleted {
  kind: "completed";
  result: string;
  usage: TaskUsage;
}

/** Résultat final : la tâche a échoué (limite de tours, erreur d'exécution, session sans résultat). */
export interface SessionFailed {
  kind: "failed";
  reason: TaskFailureReason;
  message: string;
  usage?: TaskUsage;
}

/** Message d'une session d'agent, exprimé en termes du domaine (jamais en `SDKMessage`). */
export type SessionMessage = AgentText | ToolUse | ToolResults | SessionCompleted | SessionFailed;
