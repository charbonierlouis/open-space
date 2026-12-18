/**
 * Shared kernel — contexte « Organisation » : actions d'organisation d'un agent (#212, protocole
 * v23). Pendant une tâche, tout agent embauché peut, par les outils internes du bridge
 * (`ORGANISATION_MCP_SERVER_NAME`), lire son équipe et créer directement une tâche, sans demande à
 * l'utilisateur. Le bridge n'a pas de stockage : il diffuse la demande (`agent.action`) aux onglets,
 * l'onglet appelle le serveur, qui crée la tâche et fait foi, puis répond (`agent.action_result`).
 * Langage ubiquitaire, bornes et règles appliqués à l'identique par le site, le serveur et le bridge.
 * Étendu aux workflows (#213, protocole v24) : créer un workflow, en lancer un sur une tâche créée
 * depuis la même tâche source. Voir docs/architecture.md, « Tâches créées par un agent (#212, v23 ;
 * workflows #213, v24) ».
 */
import {
  AGENT_ACTIONS_PROTOCOL_VERSION,
  AGENT_WORKFLOW_ACTIONS_PROTOCOL_VERSION,
} from "./connection";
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

/**
 * Outil de lecture du catalogue des workflows (#213) : catalogue du contexte, workflows créés
 * pendant la session et budgets restants. Aucun effet.
 */
export const LIST_WORKFLOWS_TOOL = "list_workflows";

/** Outil de création d'un workflow (`AgentWorkflowCreation`), exécutée par le serveur (#213). */
export const CREATE_WORKFLOW_TOOL = "create_workflow";

/** Outil de lancement d'un workflow sur une tâche (`AgentWorkflowStart`), par le serveur (#213). */
export const START_WORKFLOW_TOOL = "start_workflow";

/** Outils des tâches (#212, v23) : présentés dès que la session a le contexte d'organisation. */
export const TASK_ORGANISATION_TOOLS = [LIST_TEAM_TOOL, CREATE_TASK_TOOL] as const;

/**
 * Outils des workflows (#213, v24) : présentés seulement si le contexte porte
 * `organisation.workflows`.
 */
export const WORKFLOW_ORGANISATION_TOOLS = [
  LIST_WORKFLOWS_TOOL,
  CREATE_WORKFLOW_TOOL,
  START_WORKFLOW_TOOL,
] as const;

/** Catalogue complet des outils du serveur d'organisation, dans l'ordre présenté au modèle. */
export const ORGANISATION_TOOLS = [
  ...TASK_ORGANISATION_TOOLS,
  ...WORKFLOW_ORGANISATION_TOOLS,
] as const;

/**
 * Outils d'organisation présentés à une session : ceux des tâches, plus ceux des workflows si le
 * contexte porte `organisation.workflows` (site et bridge v24).
 */
export function organisationTools(context: { readonly workflows: boolean }): string[] {
  return context.workflows ? [...ORGANISATION_TOOLS] : [...TASK_ORGANISATION_TOOLS];
}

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

/**
 * Nombre maximal de workflows créés depuis une même tâche source, toutes tentatives confondues
 * (#213 ; compté par le serveur, le site transmet le reste dans `remainingWorkflowCreations`).
 */
export const MAX_WORKFLOWS_CREATED_PER_TASK = 2;

/**
 * Nombre maximal de workflows lancés depuis une même tâche source (`start_workflow` et
 * `create_task` avec `workflowId`), toutes tentatives confondues (#213 ; reste transmis dans
 * `remainingWorkflowStarts`).
 */
export const MAX_WORKFLOW_STARTS_PER_TASK = 5;

/** Nombre maximal de workflows dans le catalogue du contexte d'organisation (#213). */
export const MAX_ORGANISATION_WORKFLOWS = 50;

/** Nombre maximal de membres de l'équipe dans le contexte d'organisation. */
export const MAX_ORGANISATION_TEAM = 100;

/** Nombre maximal de bureaux dans le contexte d'organisation. */
export const MAX_ORGANISATION_OFFICES = 100;

/** Longueur maximale de chaque texte du contexte d'organisation (nom, rôle, nom de bureau). */
export const MAX_ORGANISATION_FIELD_LENGTH = 255;

/** Taille maximale (octets, JSON) de l'entrée brute d'un outil d'organisation rendue par le modèle. */
export const MAX_AGENT_ACTION_INPUT_BYTES = 16 * 1024;

/**
 * Taille maximale (octets, JSON) de l'entrée brute de `create_workflow` (#213) : un brouillon
 * complet est plus long qu'une tâche. Les autres outils restent à `MAX_AGENT_ACTION_INPUT_BYTES`.
 */
export const MAX_AGENT_WORKFLOW_INPUT_BYTES = 64 * 1024;

/** Longueur maximale du `message` d'un refus (`agent.action_result`), coupé par le bridge. */
export const MAX_AGENT_ACTION_MESSAGE_LENGTH = 500;

/**
 * Délai d'attente d'une réponse définitive à un `agent.action`. Au-delà, le bridge rend une erreur
 * d'outil au modèle (la tâche a pu être créée) et ignore toute réponse tardive.
 */
export const AGENT_ACTION_TIMEOUT_MS = 30_000;

/** Forme de `requestId` d'une action d'organisation, généré par le bridge. Sans drapeau `g` / `y`. */
export const AGENT_ACTION_REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Sorte d'action d'organisation : création de tâche (v23), création et lancement de workflow
 * (v24, `AGENT_WORKFLOW_ACTIONS_PROTOCOL_VERSION`).
 */
export type AgentActionKind = "create_task" | "create_workflow" | "start_workflow";

const AGENT_ACTION_KIND_RECORD: Record<AgentActionKind, true> = {
  create_task: true,
  create_workflow: true,
  start_workflow: true,
};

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
 *    tâche source) ; avec `agentId`, égal au bureau de cet agent s'il est fourni ;
 *  - `workflowId` (v24, seulement si le contexte porte `organisation.workflows`) : workflow de
 *    l'entreprise dans lequel la tâche est lancée dès sa création, dans la même transaction (refus
 *    du lancement ⇒ rien n'est créé). Exclut `agentId` et `officeId` (`invalid_action`) : l'agent
 *    et le bureau sont ceux de la première étape. Consomme une création de tâche ET un lancement.
 */
export interface AgentTaskCreation {
  kind: "create_task";
  title: string;
  description?: string;
  agentId?: Id;
  officeId?: Id;
  workflowId?: Id;
}

/** Suite d'une étape de workflow : une autre étape (`stepId`), ou « Terminer » (miroir du web). */
export type AgentWorkflowContinuation = { kind: "end" } | { kind: "step"; stepId: string };

/** Champs communs d'une étape d'un workflow créé par un agent. */
interface AgentWorkflowStepBase {
  /** Identifiant propre au workflow (les suites s'y réfèrent). */
  id: string;
  title: string;
  /** Consignes de l'étape, écrites par l'agent : non vérifiées par l'utilisateur. */
  instructions: string;
  /** Agent de l'étape, membre de `organisation.team` (jamais nul, jamais le CEO). */
  agentId: Id;
}

/** Étape de travail : une seule suite. */
export interface AgentWorkflowWorkStep extends AgentWorkflowStepBase {
  type: "work";
  next: AgentWorkflowContinuation;
}

/** Étape de contrôle : une suite si c'est bon, une autre si ce n'est pas bon. */
export interface AgentWorkflowCheckStep extends AgentWorkflowStepBase {
  type: "check";
  onOk: AgentWorkflowContinuation;
  onKo: AgentWorkflowContinuation;
}

export type AgentWorkflowStep = AgentWorkflowWorkStep | AgentWorkflowCheckStep;

/**
 * Création d'un workflow demandée par un agent (#213, v24) : brouillon complet, miroir de
 * `WorkflowDraft` du web où chaque étape a son agent. Le bridge ne vérifie que la forme (types,
 * 1 à `MAX_WORKFLOW_STEPS` étapes, suites bien formées, `maxLoops` entier, agents dans
 * `organisation.team`, entrée ≤ `MAX_AGENT_WORKFLOW_INPUT_BYTES`) et complète `description` ("")
 * et `maxLoops` (`DEFAULT_MAX_LOOPS`) s'ils manquent ; le serveur applique `checkWorkflowDraft` et
 * rend son premier refus (`invalid_action`, message « « <champ> » : <message> »). Le workflow créé
 * est un workflow de l'entreprise (`origin: "custom"`), visible et modifiable par l'utilisateur.
 */
export interface AgentWorkflowCreation {
  kind: "create_workflow";
  name: string;
  description: string;
  steps: AgentWorkflowStep[];
  startStepId: string;
  maxLoops: number;
}

/**
 * Lancement d'un workflow de l'entreprise sur une tâche CIBLE (#213, v24). La cible doit avoir été
 * créée par `create_task` depuis la même tâche source (n'importe quelle tentative), être au Backlog
 * ou À faire, sans workflow en cours, et différer de la tâche source. Workflow par défaut ou à
 * réparer : `workflow_not_launchable`.
 */
export interface AgentWorkflowStart {
  kind: "start_workflow";
  workflowId: Id;
  taskId: Id;
}

/** Action d'organisation demandée par un agent, discriminée par `kind`. */
export type AgentAction = AgentTaskCreation | AgentWorkflowCreation | AgentWorkflowStart;

/**
 * Version négociée minimale pour émettre (et rejouer) une action vers une connexion, et pour en
 * accepter la réponse : `AGENT_WORKFLOW_ACTIONS_PROTOCOL_VERSION` pour une action de workflow ou
 * une création de tâche lancée dans un workflow, `AGENT_ACTIONS_PROTOCOL_VERSION` sinon.
 */
export function agentActionProtocolVersion(action: AgentAction): number {
  if (action.kind === "create_task" && action.workflowId === undefined) {
    return AGENT_ACTIONS_PROTOCOL_VERSION;
  }
  return AGENT_WORKFLOW_ACTIONS_PROTOCOL_VERSION;
}

/** Statut d'une tâche créée par un agent : « À faire » si confiée, sinon Backlog. */
export type AgentCreatedTaskStatus = Extract<TaskStatus, "todo" | "backlog">;

/**
 * Exécution de workflow lancée par un agent (#213) : `agentId` est l'agent de la première étape,
 * chez qui la tâche passe « En cours ».
 */
export interface AgentWorkflowRunStarted {
  runId: Id;
  workflowId: Id;
  agentId: Id;
}

/**
 * Tâche créée par le serveur en réponse à `create_task` (`officeId` : bureau effectif). Sans
 * `workflowId` demandé : « À faire » ou Backlog, sans `workflowRun`. Avec (v24) : « En cours » chez
 * l'agent de la première étape, `workflowRun` présent, de même `workflowId` que la demande.
 */
export type AgentTaskCreated =
  | {
      kind: "create_task";
      taskId: Id;
      taskStatus: AgentCreatedTaskStatus;
      officeId: Id;
      workflowRun?: never;
    }
  | {
      kind: "create_task";
      taskId: Id;
      taskStatus: Extract<TaskStatus, "in_progress">;
      officeId: Id;
      workflowRun: AgentWorkflowRunStarted;
    };

/** Workflow créé par le serveur en réponse à `create_workflow` (#213). */
export interface AgentWorkflowCreated {
  kind: "create_workflow";
  workflowId: Id;
}

/** Workflow lancé par le serveur en réponse à `start_workflow` : `taskId` = cible demandée (#213). */
export interface AgentWorkflowStarted extends AgentWorkflowRunStarted {
  kind: "start_workflow";
  taskId: Id;
}

/** Résultat d'une action d'organisation, de même `kind` que l'action demandée. */
export type AgentActionResult = AgentTaskCreated | AgentWorkflowCreated | AgentWorkflowStarted;

/**
 * Motif d'un refus d'action d'organisation (`agent.action_result`), décidé par le serveur ou par
 * l'onglet. Le délai dépassé, l'absence d'onglet et l'annulation sont locaux au bridge : jamais sur
 * le fil.
 */
export type AgentActionRefusalCode =
  /**
   * Action mal formée : titre vide ou trop long, champ invalide, bureau ≠ bureau de l'agent,
   * `workflowId` avec `agentId` ou `officeId`, brouillon de workflow refusé par le domaine (message
   * « « <champ> » : <message du domaine> »).
   */
  | "invalid_action"
  /** Agent cible hors de l'entreprise, CEO, ou sans bureau. */
  | "unknown_agent"
  /** Bureau hors de l'entreprise. */
  | "unknown_office"
  /** La tâche source est à `MAX_DELEGATION_DEPTH`. */
  | "depth_exceeded"
  /**
   * Budget de la tâche source épuisé : `MAX_TASKS_CREATED_PER_TASK` tâches,
   * `MAX_WORKFLOWS_CREATED_PER_TASK` workflows créés ou `MAX_WORKFLOW_STARTS_PER_TASK` lancements
   * (le message précise lequel).
   */
  | "budget_exhausted"
  /** Tâche source absente, pas en cours, autre tentative ou autre agent. */
  | "source_inactive"
  /**
   * L'onglet n'a pas pu obtenir de réponse du serveur (réseau, session web expirée…). Seul refus
   * non définitif : un autre onglet peut encore répondre (voir `isFinalAgentActionOutcome`).
   */
  | "unavailable"
  /** Workflow absent de l'entreprise (#213, réponse à une action v24 seulement). */
  | "unknown_workflow"
  /** Workflow par défaut, ou à réparer (agent d'étape renvoyé, à choisir ou sans bureau) (#213). */
  | "workflow_not_launchable"
  /**
   * Tâche cible absente, égale à la tâche source, créée depuis une autre source ou par
   * l'utilisateur, ni au Backlog ni À faire, ou déjà dans un workflow en cours (#213).
   */
  | "task_not_launchable";

const AGENT_ACTION_REFUSAL_CODE_RECORD: Record<AgentActionRefusalCode, true> = {
  invalid_action: true,
  unknown_agent: true,
  unknown_office: true,
  depth_exceeded: true,
  budget_exhausted: true,
  source_inactive: true,
  unavailable: true,
  unknown_workflow: true,
  workflow_not_launchable: true,
  task_not_launchable: true,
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

/**
 * Budgets de workflows du contexte (`AgentWorkflowContext`, #213) : entiers dans
 * [0, `MAX_WORKFLOWS_CREATED_PER_TASK`] et [0, `MAX_WORKFLOW_STARTS_PER_TASK`]. Zéro est valide :
 * l'outil reste présenté et l'appel est refusé localement par le bridge. Le bridge refuse un
 * contexte qui ne la respecte pas.
 */
export function isAgentWorkflowBudget(
  remainingWorkflowCreations: number,
  remainingWorkflowStarts: number,
): boolean {
  const within = (value: number, max: number) =>
    Number.isInteger(value) && value >= 0 && value <= max;
  return (
    within(remainingWorkflowCreations, MAX_WORKFLOWS_CREATED_PER_TASK) &&
    within(remainingWorkflowStarts, MAX_WORKFLOW_STARTS_PER_TASK)
  );
}
