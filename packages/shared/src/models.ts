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

export interface Agent {
  id: Id;
  name: string;
  role: string;
  systemPrompt: string;
  allowedTools: string[];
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
