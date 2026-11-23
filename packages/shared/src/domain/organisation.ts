/**
 * Shared kernel — contexte « Organisation » : l'entreprise, ses bureaux, ses agents et leurs
 * tâches (voir docs/architecture.md).
 */
import type { Id } from "./ids";
import type { ToolApprovalPolicy } from "./permissions";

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
