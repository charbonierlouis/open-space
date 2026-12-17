/**
 * Shared kernel — contexte « Organisation » : actions d'organisation d'un agent (#212, protocole
 * v23). Pendant une tâche, tout agent embauché peut, par les outils internes du bridge
 * (`ORGANISATION_MCP_SERVER_NAME`), lire son équipe et créer directement une tâche, sans demande à
 * l'utilisateur. Le bridge n'a pas de stockage : il diffuse la demande (`agent.action`) aux onglets,
 * l'onglet appelle le serveur, qui crée la tâche et fait foi, puis répond (`agent.action_result`).
 * Langage ubiquitaire, bornes et règles appliqués à l'identique par le site, le serveur et le bridge
 * (voir docs/architecture.md, « Tâches créées par un agent (#212, v23) »). Conçu pour s'étendre aux
 * workflows (#213) : nouvelles sortes d'action et de résultat discriminées par `kind`.
 */
import type { Id } from "./ids";
import type { TaskStatus } from "./organisation";

/**
 * Serveur MCP en processus du bridge qui porte les outils d'organisation. Le `_` le rend
 * incompatible avec `TOOL_ID_PATTERN` : aucun connecteur ne peut prendre ce nom (nom réservé,
 * ignoré parmi les outils reliés).
 */
export const ORGANISATION_MCP_SERVER_NAME = "open_space_organisation";

/** Outil de lecture du contexte d'organisation (équipe, bureaux, budget restant) : aucun effet. */
export const LIST_TEAM_TOOL = "list_team";

/** Outil de création d'une tâche (`AgentTaskCreation`), exécutée par le serveur. */
export const CREATE_TASK_TOOL = "create_task";

/** Outils du serveur d'organisation, dans l'ordre présenté au modèle (#213 en ajoutera). */
export const ORGANISATION_TOOLS = [LIST_TEAM_TOOL, CREATE_TASK_TOOL] as const;

/**
 * Profondeur de délégation maximale : 0 pour une tâche saisie par l'utilisateur, une routine ou le
 * CEO ; une tâche créée par un agent a la profondeur de sa tâche source + 1. Une tâche de cette
 * profondeur ne reçoit pas les outils d'organisation, et le serveur refuse toute création depuis
 * elle (`depth_exceeded`).
 */
export const MAX_DELEGATION_DEPTH = 2;

/**
 * Nombre maximal de tâches créées depuis une même tâche source, toutes tentatives confondues
 * (compté par le serveur ; le site transmet le reste dans `remainingTaskCreations`).
 */
export const MAX_TASKS_CREATED_PER_TASK = 5;

/** Longueur maximale de la description d'une tâche créée par un agent (refus au-delà). */
export const MAX_AGENT_TASK_DESCRIPTION_LENGTH = 4_000;

/** Nombre maximal de membres de l'équipe dans le contexte d'organisation. */
export const MAX_ORGANISATION_TEAM = 100;

/** Nombre maximal de bureaux dans le contexte d'organisation. */
export const MAX_ORGANISATION_OFFICES = 100;

/** Longueur maximale de chaque texte du contexte d'organisation (nom, rôle, nom de bureau). */
export const MAX_ORGANISATION_FIELD_LENGTH = 255;

/** Taille maximale (octets, JSON) de l'entrée brute d'un outil d'organisation rendue par le modèle. */
export const MAX_AGENT_ACTION_INPUT_BYTES = 16 * 1024;

/** Longueur maximale du `message` d'un refus (`agent.action_result`), coupé par le bridge. */
export const MAX_AGENT_ACTION_MESSAGE_LENGTH = 500;

/**
 * Délai d'attente d'une réponse définitive à un `agent.action`. Au-delà, le bridge rend une erreur
 * d'outil au modèle (la tâche a pu être créée) et ignore toute réponse tardive.
 */
export const AGENT_ACTION_TIMEOUT_MS = 30_000;

/** Forme de `requestId` d'une action d'organisation, généré par le bridge. Sans drapeau `g` / `y`. */
export const AGENT_ACTION_REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** Sorte d'action d'organisation (v23 : création de tâche ; #213 ajoutera les workflows). */
export type AgentActionKind = "create_task";

const AGENT_ACTION_KIND_RECORD: Record<AgentActionKind, true> = { create_task: true };

/** Liste exhaustive des sortes d'action, vérifiée à la compilation. */
export const AGENT_ACTION_KINDS = Object.keys(
  AGENT_ACTION_KIND_RECORD,
) as readonly AgentActionKind[];

/** Garde d'une valeur NON fiable : est-ce une sorte d'action connue ? */
export function isAgentActionKind(value: unknown): value is AgentActionKind {
  return (AGENT_ACTION_KINDS as readonly unknown[]).includes(value);
}

/**
 * Création d'une tâche demandée par un agent (objet-valeur), émise dans `agent.action.action` après
 * validation par le bridge. Textes venant du modèle : non fiables, rognés et neutralisés par le
 * bridge, revalidés par le site et le serveur, affichés en texte brut.
 *  - `title` : 1 à `MAX_TASK_TITLE_LENGTH` caractères après rognage, sur une ligne ;
 *  - `description` : facultative (absente si vide), au plus `MAX_AGENT_TASK_DESCRIPTION_LENGTH` ;
 *  - `agentId` : agent CIBLE, membre du contexte d'organisation (jamais le CEO) ; présent ⇒ tâche
 *    « À faire » dans le bureau de cet agent ; absent ⇒ tâche au Backlog ;
 *  - `officeId` : bureau du contexte ; sans `agentId`, bureau du Backlog (absent : bureau de la
 *    tâche source) ; avec `agentId`, égal au bureau de cet agent s'il est fourni.
 */
export interface AgentTaskCreation {
  kind: "create_task";
  title: string;
  description?: string;
  agentId?: Id;
  officeId?: Id;
}

/** Action d'organisation demandée par un agent, discriminée par `kind`. */
export type AgentAction = AgentTaskCreation;

/** Statut d'une tâche créée par un agent : « À faire » si confiée, sinon Backlog. */
export type AgentCreatedTaskStatus = Extract<TaskStatus, "todo" | "backlog">;

/** Tâche créée par le serveur en réponse à `create_task` (`officeId` : bureau effectif). */
export interface AgentTaskCreated {
  kind: "create_task";
  taskId: Id;
  taskStatus: AgentCreatedTaskStatus;
  officeId: Id;
}

/** Résultat d'une action d'organisation, de même `kind` que l'action demandée. */
export type AgentActionResult = AgentTaskCreated;

/**
 * Motif d'un refus d'action d'organisation (`agent.action_result`), décidé par le serveur ou par
 * l'onglet. Le délai dépassé, l'absence d'onglet et l'annulation sont locaux au bridge : jamais sur
 * le fil.
 */
export type AgentActionRefusalCode =
  /** Action mal formée : titre vide ou trop long, champ invalide, bureau ≠ bureau de l'agent. */
  | "invalid_action"
  /** Agent cible hors de l'entreprise, CEO, ou sans bureau. */
  | "unknown_agent"
  /** Bureau hors de l'entreprise. */
  | "unknown_office"
  /** La tâche source est à `MAX_DELEGATION_DEPTH`. */
  | "depth_exceeded"
  /** `MAX_TASKS_CREATED_PER_TASK` tâches déjà créées depuis la tâche source. */
  | "budget_exhausted"
  /** Tâche source absente, pas en cours, autre tentative ou autre agent. */
  | "source_inactive"
  /**
   * L'onglet n'a pas pu obtenir de réponse du serveur (réseau, session web expirée…). Seul refus
   * non définitif : un autre onglet peut encore répondre (voir `isFinalAgentActionOutcome`).
   */
  | "unavailable";

const AGENT_ACTION_REFUSAL_CODE_RECORD: Record<AgentActionRefusalCode, true> = {
  invalid_action: true,
  unknown_agent: true,
  unknown_office: true,
  depth_exceeded: true,
  budget_exhausted: true,
  source_inactive: true,
  unavailable: true,
};

/** Liste exhaustive des motifs de refus, vérifiée à la compilation. */
export const AGENT_ACTION_REFUSAL_CODES = Object.keys(
  AGENT_ACTION_REFUSAL_CODE_RECORD,
) as readonly AgentActionRefusalCode[];

/** Garde d'une valeur NON fiable : est-ce un motif de refus connu ? */
export function isAgentActionRefusalCode(value: unknown): value is AgentActionRefusalCode {
  return (AGENT_ACTION_REFUSAL_CODES as readonly unknown[]).includes(value);
}

/**
 * Issue d'une action d'organisation, rendue par l'onglet (`agent.action_result.outcome`).
 * `message` : texte du site (français), au plus `MAX_AGENT_ACTION_MESSAGE_LENGTH`, rendu au modèle
 * comme erreur d'outil après neutralisation.
 */
export type AgentActionOutcome =
  | { status: "done"; result: AgentActionResult }
  | { status: "refused"; code: AgentActionRefusalCode; message: string };

/**
 * L'issue conclut-elle la demande ? Oui pour une tâche créée et pour tout refus du serveur ; non
 * pour `unavailable` : le bridge attend alors les autres onglets, et ne rend ce refus que si tous
 * ceux qui ont reçu la demande l'ont rendu, ou à l'échéance.
 */
export function isFinalAgentActionOutcome(outcome: AgentActionOutcome): boolean {
  return outcome.status === "done" || outcome.code !== "unavailable";
}

/**
 * Règle commune « la session reçoit-elle les outils d'organisation ? » : profondeur entière dans
 * [0, `MAX_DELEGATION_DEPTH`[ et budget entier dans [1, `MAX_TASKS_CREATED_PER_TASK`]. Le site
 * n'envoie le contexte que si elle est vraie ; le bridge refuse un contexte qui ne la respecte pas.
 */
export function canCreateAgentTasks(sourceDepth: number, remainingTaskCreations: number): boolean {
  return (
    Number.isInteger(sourceDepth) &&
    sourceDepth >= 0 &&
    sourceDepth < MAX_DELEGATION_DEPTH &&
    Number.isInteger(remainingTaskCreations) &&
    remainingTaskCreations >= 1 &&
    remainingTaskCreations <= MAX_TASKS_CREATED_PER_TASK
  );
}
