/**
 * Shared kernel — contexte « Organisation » : l'entreprise, ses bureaux, ses agents et leurs
 * tâches (voir docs/architecture.md, section « Organisation (#5) »). Ce sont les formes communes
 * (langage publié) : les invariants et les champs propres au web (horodatages, échec, consommation)
 * vivent dans `apps/web/src/features/organisation/domain`, dont les entités étendent ces types.
 */
import type { Id } from "./ids";
import type { ToolApprovalPolicy } from "./permissions";

/**
 * Bornes du nombre de places d'un bureau : partagées par Organisation (invariant) et la scène
 * (postes de travail), qui ne s'importent pas l'une l'autre.
 */
export const MIN_OFFICE_SEATS = 3;
export const MAX_OFFICE_SEATS = 6;

export interface Office {
  id: Id;
  name: string;
  /**
   * Dossier de travail local (sur la machine du bridge) dans lequel travaillent les agents du
   * bureau : chemin relatif à la racine des espaces de travail du bridge, normalisé, sans `..`.
   */
  workingDirectory: string;
  /** Nombre de places (entier de 3 à 6) : un bureau n'a jamais plus d'agents que de places. */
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
