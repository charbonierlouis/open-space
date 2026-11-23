/** Modèles métier d'Open Space : l'entreprise, ses bureaux, ses agents et leurs tâches. */

export type Id = string;

/** Ce que l'agent est en train de faire, utilisé pour choisir son animation dans la scène 3D. */
export type AgentActivity =
  | "idle"
  | "thinking"
  | "reading"
  | "editing"
  | "running_command"
  | "waiting_permission"
  | "done"
  | "error";

export interface Office {
  id: Id;
  name: string;
  /** Dossier de travail local (sur la machine du bridge) dans lequel travaillent les agents du bureau. */
  workingDirectory: string;
  seats: number;
}

/**
 * Politique d'approbation des outils d'un agent (validation par le manager, #4). À ne pas
 * confondre avec le `permissionMode` du SDK Claude Agent, que le bridge fixe toujours à `default`.
 *  - `ask_always` : seuls les `allowedTools` de l'agent sont exécutés sans demande ; tout autre
 *    outil fait l'objet d'une `permission.request` à l'utilisateur.
 *  - `auto_read_only` : comme `ask_always`, mais les outils en lecture seule (`READ_ONLY_TOOLS`)
 *    sont aussi exécutés sans demande, même s'ils ne figurent pas dans `allowedTools`.
 * Dans les deux cas, le confinement des outils fichiers au dossier de travail reste un refus
 * définitif : un accès hors du dossier n'est jamais soumis à l'utilisateur.
 */
export type ToolApprovalPolicy = "ask_always" | "auto_read_only";

/**
 * Outils en lecture seule auto-approuvés par la politique `auto_read_only` (lecture locale,
 * confinée au dossier de travail). `WebFetch` / `WebSearch` n'en font volontairement pas partie :
 * une requête réseau peut faire fuiter des données.
 */
export const READ_ONLY_TOOLS: readonly string[] = ["Read", "Glob", "Grep", "LS"];

export interface Agent {
  id: Id;
  name: string;
  role: string;
  systemPrompt: string;
  /** Outils exécutés sans demande (noms d'outils du SDK). */
  allowedTools: string[];
  /** Que faire des outils hors `allowedTools` (voir `ToolApprovalPolicy`). */
  toolApproval: ToolApprovalPolicy;
  model: string;
  officeId: Id | null;
  appearance: {
    color: string;
  };
}

export type TaskStatus = "todo" | "in_progress" | "review" | "done";

export interface Task {
  id: Id;
  title: string;
  description: string;
  status: TaskStatus;
  officeId: Id;
  agentId: Id | null;
  result: string | null;
}

/**
 * Consommation d'une tâche, issue du message `result` du SDK Claude Agent (cumul sur la session).
 * Les compteurs de cache sont distincts des tokens d'entrée facturés plein tarif.
 */
export interface TaskUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadInputTokens: number;
  cacheCreationInputTokens: number;
  /** Coût estimé en dollars US, tel que calculé par le SDK. */
  costUsd: number;
  durationMs: number;
  numTurns: number;
}
