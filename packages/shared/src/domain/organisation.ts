/**
 * Shared kernel — contexte « Organisation » : l'entreprise, ses bureaux, ses agents et leurs
 * tâches (voir docs/architecture.md, section « Organisation (#5) »). Ce sont les formes communes
 * (langage publié) : les invariants et les champs propres au web (horodatages, échec, consommation)
 * vivent dans `apps/web/src/features/organisation/domain`, dont les entités étendent ces types.
 */
import type { Id } from "./ids";
import type { ConnectorLevels, ToolApprovalPolicy } from "./permissions";
import type { SkillLevels } from "./skills";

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
  /**
   * Outils intégrés que l'agent peut DEMANDER (#69), en plus de ses `allowedTools` : liste fermée,
   * tout autre outil intégré lui est interdit (« Jamais »), refusé sans demande. Dérivée par le web
   * de ses capacités (`CAPABILITY_TOOLS`). Absente = agent d'avant v18 : tout outil hors des outils
   * auto-approuvés est soumis à l'utilisateur.
   */
  requestableTools?: string[];
  /**
   * Niveau par connecteur (#207, `ConnectorLevel`) : identifiant de connecteur → niveau. Absent, ou
   * connecteur absent : défaut (outil annoté lecture seule automatique, sinon demandé). Ne passe au
   * bridge que si la version négociée atteint `CONNECTOR_LEVELS_PROTOCOL_VERSION`.
   */
  connectorLevels?: ConnectorLevels;
  /**
   * Niveau par skill de l'espace de travail (#209, `SkillLevel`) : nom de skill → niveau. Absent,
   * ou skill absente : chaque appel de `Skill` est demandé. Renseigné par « Toujours autoriser »
   * (`auto`) puis modifiable sur la fiche. Ne passe au bridge que si la version négociée atteint
   * `SKILL_LEVELS_PROTOCOL_VERSION`.
   */
  skillLevels?: SkillLevels;
  /** Que faire des outils permis hors `allowedTools` (voir `ToolApprovalPolicy`). */
  toolApproval: ToolApprovalPolicy;
  model: string;
  officeId: Id | null;
  appearance: {
    color: string;
  };
}

/**
 * Statut d'une tâche, dans l'ordre des colonnes du tableau : Backlog → À faire → En cours →
 * À valider → Terminé.
 *  - `backlog` : tâche notée, pas encore confiée à un agent (`agentId` nul) ; jamais envoyée au
 *    bridge, la répartition l'ignore. L'affecter à un agent la passe `todo`.
 *  - `todo` : confiée à un agent, en attente de répartition vers le bridge.
 *  - `in_progress` : une session de l'agent l'exécute (posé au `task.started` du bridge).
 *  - `review` : terminée par l'agent, en attente de la relecture du manager.
 *  - `done` : validée par le manager (terminal).
 * N'apparaît dans aucun message du protocole WebSocket (le bridge ne connaît que `taskId`).
 */
export type TaskStatus = "backlog" | "todo" | "in_progress" | "review" | "done";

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
 * Longueur maximale du titre d'une tâche, après rognage (invariant de `Task`, #10). Partagée depuis
 * #212 : le bridge l'applique à `create_task` avant d'émettre `agent.action`, le serveur à toute
 * création ; un titre plus long est refusé, jamais tronqué.
 */
export const MAX_TASK_TITLE_LENGTH = 200;
