import type { AgentCapability, SkillLevels, DeliverableKind, Id } from "@open-space/shared/domain";
import type { Agent, AgentChanges } from "../domain/agent";
import type { AgentGroup, AgentGroupDraft } from "../domain/agent-group";
import type { AlwaysAllowed } from "./always-allow-tool";
import type { BreakRoom } from "../domain/break-room";
import type { CeoTeamMember } from "../domain/ceo-team";
import type { PendingQuestionItem } from "./list-pending-questions";
import type { TaskAssignment, TaskResumption } from "../domain/dispatch";
import type { TaskDeliverable } from "../domain/deliverable";
import type { FloorSlot } from "../domain/floor-slot";
import type { ModelChoice } from "../domain/model-choice";
import type { Office, OfficeChanges, OfficeDraft } from "../domain/office";
import type { Result } from "../domain/result";
import type { ToolAccess } from "../domain/tool-access";
import type { CapabilityLevels } from "../domain/tool-policy";
import type { CustomProfileDraft } from "../domain/custom-profile";
import type { RecruitmentProfile } from "../domain/recruitment-catalogue";
import type {
  AliveSession,
  ReportedSession,
  CeoDecisionSource,
  TaskDraft,
  TaskView,
} from "../domain/task";
import type { TaskLifecycleEvent } from "../domain/task-lifecycle";

/**
 * Demande de recrutement (#299) : le profil choisi, le bureau où l'agent prend place et le modèle
 * (alias, `""` pour celui du compte). Le serveur résout le profil et construit la fiche lui-même.
 */
export interface HireAgentRequest {
  readonly profileId: string;
  readonly officeId: Id;
  readonly model: string;
}

/**
 * Duplication d'un agent (#444) : les seuls choix du navigateur. Rôle, consignes et droits sont
 * copiés par le serveur, jamais envoyés.
 */
export interface DuplicateAgentRequest {
  readonly officeId: Id;
  readonly name: string;
  readonly color: string;
  /** Alias, `""` pour le modèle du compte ; absent : celui de la source. */
  readonly model?: string;
  /** Absent : l'accès de la source, réduit à ce que le bureau offre. */
  readonly toolAccess?: ToolAccess;
}

/**
 * Modification d'un agent : sa configuration (champs de la fiche) et, s'il change de bureau, le
 * bureau cible (l'agent prend le premier poste libre). Les deux partent dans **un seul** appel : le
 * serveur les applique ensemble ou pas du tout.
 */
export interface AgentRevisionRequest {
  readonly changes: AgentChanges;
  /** Absent : l'agent ne change pas de bureau. */
  readonly officeId?: Id;
}

/**
 * Création d'une tâche : sans `agentId`, elle arrive dans le Backlog (aucune session) ; avec un agent
 * du bureau ou un groupe (`groupId`, #415), elle est à faire. Jamais les deux.
 */
export type TaskCreationRequest = TaskDraft & {
  readonly officeId: Id;
  readonly agentId?: Id;
  readonly groupId?: Id;
};

/**
 * Action de l'utilisateur sur le statut d'une tâche : valider (`approve`), redemander (`rework`, avec
 * un retour de relecture facultatif de 2 000 caractères au plus), remettre à faire une tâche en
 * cours (`reset`) ou relancer une tâche en échec (`retry`).
 */
export type TaskStatusChange =
  | { readonly action: "approve" | "reset" | "retry" }
  | { readonly action: "rework"; readonly feedback?: string };

/** Réponse à la question d'un agent (#260) ; `attemptId` : celui de la question affichée. */
export interface QuestionAnswerRequest {
  readonly attemptId: Id;
  readonly answer: string;
}

/**
 * Les tâches lues. `truncated` : l'adapter s'est arrêté avant la dernière page (plafond de pages) ;
 * la liste est incomplète mais exploitable.
 */
export interface TaskList {
  readonly tasks: readonly TaskView[];
  readonly truncated: boolean;
}

/** Filtres de la galerie des livrables (#124) ; tous facultatifs, cumulatifs. */
export interface DeliverableFilters {
  readonly officeId?: Id;
  readonly agentId?: Id;
  readonly taskId?: Id;
  readonly kind?: DeliverableKind;
  /** Texte cherché dans le titre ou le chemin. */
  readonly q?: string;
  /** Taille de page (1 à 200, 50 par défaut côté serveur). */
  readonly limit?: number;
  readonly offset?: number;
}

/** Une page de livrables (métadonnées), du plus récent au plus ancien. */
export interface DeliverablePage {
  readonly deliverables: readonly TaskDeliverable[];
  /** `offset` de la page suivante, `null` à la dernière. */
  readonly nextOffset: number | null;
}

/**
 * Décision du CEO acceptée (#88) : à qui confier la tâche, pourquoi, et la consigne reformulée
 * éventuelle (vide ou absente : la description d'origine est conservée).
 */
export interface CeoAssignmentRequest {
  readonly agentId: Id;
  readonly reason: string;
  readonly reformulatedPrompt?: string;
  /** Qui a choisi l'agent (`ceo` par défaut) ; « user » : pas de consigne reformulée. */
  readonly source?: CeoDecisionSource;
}

/** Pourquoi un appel à l'API de l'Organisation a échoué, vu du navigateur. */
export type OrganisationApiFailure =
  /** Réseau, API désactivée (503), erreur serveur ou réponse illisible : rien d'exploitable. */
  | { readonly kind: "unavailable" }
  /** L'API a refusé la requête (validation, conflit…) avec un message affichable. */
  | {
      readonly kind: "rejected";
      readonly code: string;
      readonly message: string;
      readonly field?: string;
    };

/**
 * Port sortant : l'API locale de l'Organisation (`/api/offices`, `/api/agents`) lue depuis le
 * navigateur. Parle en entités du domaine ; l'adapter traduit le JSON et gère le transport.
 *
 * Contrat de durée : chaque appel (en particulier `hireAgent` et les lectures) doit se terminer en
 * **temps borné**, par un résultat ou par `unavailable` (l'adapter `fetch` pose un
 * `AbortSignal.timeout`). La file de recrutements de la session attend la fin de chaque appel : un
 * appel qui ne se terminerait jamais bloquerait tous les recrutements suivants.
 */
export interface OrganisationApi {
  /** Bureaux, dans l'ordre de création. */
  listOffices(): Promise<Result<readonly Office[], OrganisationApiFailure>>;
  listAgents(): Promise<Result<readonly Agent[], OrganisationApiFailure>>;
  /** Catalogue fusionné : le catalogue intégré, puis les profils créés par l'utilisateur. */
  listCatalogue(): Promise<Result<readonly RecruitmentProfile[], OrganisationApiFailure>>;
  /** Crée un profil personnel ; refus `invalid` (champ). Renvoie le profil de catalogue créé. */
  createCustomProfile(
    draft: CustomProfileDraft,
  ): Promise<Result<RecruitmentProfile, OrganisationApiFailure>>;
  /** Emplacements où ouvrir un bureau (étage compact : distance à l'origine, puis y, puis x), calculés par le serveur. */
  listFreeSlots(): Promise<Result<readonly FloorSlot[], OrganisationApiFailure>>;
  /**
   * Ouvre un bureau. Sans `slot`, le serveur choisit le premier emplacement libre ; un emplacement
   * pris (`slot_taken`) ou non voisin (`slot_not_adjacent`) est refusé avec un message affichable.
   */
  createOffice(draft: OfficeDraft): Promise<Result<Office, OrganisationApiFailure>>;
  /** Modifie un bureau (nom, ambiance…) ; refus `not_found` si le bureau a disparu. */
  updateOffice(
    officeId: Id,
    changes: OfficeChanges,
  ): Promise<Result<Office, OrganisationApiFailure>>;
  /**
   * Consignes d'un bureau (#445) ; chaque écriture renvoie le bureau à jour. Refus `invalid`,
   * `not_found` (bureau ou consigne disparus), `guideline_limit_reached`, `ceo_office_locked`.
   */
  addOfficeGuideline(officeId: Id, text: string): Promise<Result<Office, OrganisationApiFailure>>;
  reviseOfficeGuideline(
    officeId: Id,
    guidelineId: Id,
    text: string,
  ): Promise<Result<Office, OrganisationApiFailure>>;
  removeOfficeGuideline(
    officeId: Id,
    guidelineId: Id,
  ): Promise<Result<Office, OrganisationApiFailure>>;
  /** Ferme un bureau vide ; refus `office_not_empty` (agents ou tâches) ou `not_found`. */
  closeOffice(officeId: Id): Promise<Result<void, OrganisationApiFailure>>;
  /** Tous les groupes d'agents de l'entreprise (#414), dans l'ordre de création. */
  listGroups(): Promise<Result<readonly AgentGroup[], OrganisationApiFailure>>;
  /** Crée un groupe ; refus `invalid`, `group_name_taken`, `unknown_reference`, `agent_not_in_office`. */
  createGroup(
    officeId: Id,
    draft: AgentGroupDraft,
  ): Promise<Result<AgentGroup, OrganisationApiFailure>>;
  /** Renomme un groupe et / ou remplace ses membres ; mêmes refus, et `not_found`. */
  updateGroup(
    groupId: Id,
    changes: Partial<AgentGroupDraft>,
  ): Promise<Result<AgentGroup, OrganisationApiFailure>>;
  /** Supprime un groupe ; refus `group_has_open_tasks` ou `not_found`. */
  deleteGroup(groupId: Id): Promise<Result<void, OrganisationApiFailure>>;
  /** La salle de pause de l'entreprise (#250), `null` si elle n'en a pas. */
  getBreakRoom(): Promise<Result<BreakRoom | null, OrganisationApiFailure>>;
  /** Ajoute la salle de pause ; refus `break_room_exists`, `slot_taken`, `slot_not_adjacent`. */
  addBreakRoom(slot: FloorSlot): Promise<Result<BreakRoom, OrganisationApiFailure>>;
  /** Supprime la salle de pause ; réussit aussi s'il n'y en a plus. */
  removeBreakRoom(): Promise<Result<void, OrganisationApiFailure>>;
  /**
   * Recrute un agent ; l'API reste l'autorité (bureau plein : refus `office_full`). Le serveur rend
   * le nom unique dans le bureau : l'agent renvoyé porte le nom final, à afficher tel quel.
   */
  hireAgent(request: HireAgentRequest): Promise<Result<Agent, OrganisationApiFailure>>;
  /**
   * Copie un agent dans un bureau (#444). Refus : `not_found` (source renvoyée), `agent_name_taken`,
   * `office_full`, `unknown_reference` (bureau disparu), `agent_not_restricted`, `invalid`.
   */
  duplicateAgent(
    sourceId: Id,
    request: DuplicateAgentRequest,
  ): Promise<Result<Agent, OrganisationApiFailure>>;
  /**
   * Modifie un agent et, au besoin, le déplace (un seul appel, atomique). Refus : `not_found` (agent
   * renvoyé ailleurs), `unknown_reference` (bureau disparu), `office_full`, `agent_has_open_tasks`
   * (déplacement d'un agent occupé), `invalid` (champ).
   */
  reviseAgent(
    agentId: Id,
    revision: AgentRevisionRequest,
  ): Promise<Result<Agent, OrganisationApiFailure>>;
  /**
   * Change le modèle d'un agent embauché (#125) : `default` stocke `""`, un alias est stocké tel quel.
   * Prend effet à la prochaine tâche (une tâche en cours garde son modèle). Refus : `not_found`
   * (agent inconnu ou d'une autre entreprise), `ceo_locked` (le CEO).
   */
  changeAgentModel(
    agentId: Id,
    choice: ModelChoice,
  ): Promise<Result<Agent, OrganisationApiFailure>>;
  /**
   * Restreint un agent d'avant #69 aux capacités choisies (#185) : pose sa liste d'outils permis
   * (`[]` : rien ne peut être demandé). Prend effet à la prochaine tâche. Refus : `not_found`,
   * `agent_already_restricted` (déjà restreint), `ceo_locked`, `invalid` (champ `capabilities`).
   */
  restrictAgent(
    agentId: Id,
    capabilities: readonly AgentCapability[],
  ): Promise<Result<Agent, OrganisationApiFailure>>;
  /**
   * Règle les droits d'un agent : un niveau par capacité (agent restreint seulement ; `undefined` :
   * inchangés) et/ou un niveau par skill (#209, mêmes règles,
   * champ `skillLevels.<nom>`). Prend effet à la prochaine tâche. Refus :
   * `not_found`, `agent_not_restricted`, `ceo_locked`, `invalid` (champ `levels.<capacité>` ou
   * `skillLevels.<nom>`). Les connecteurs n'ont plus de niveaux (#290 : Claude Code les gère).
   */
  setAgentPermissions(
    agentId: Id,
    levels: CapabilityLevels | undefined,
    skillLevels?: SkillLevels,
  ): Promise<Result<Agent, OrganisationApiFailure>>;
  /**
   * « Toujours autoriser » (#207) : à partir de l'outil d'une demande de permission (et, pour
   * `Skill`, de la skill appelée, #209), passe en « Automatique » le droit concerné (capacité,
   * skill) et rend l'agent à jour avec le droit accordé ; un outil de connecteur Claude Code
   * rend un droit « pour la tâche » sans toucher à l'agent (#290). Refus : `not_found`, `ceo_locked`, `agent_not_restricted` (capacité d'un agent non
   * restreint), `invalid` (web, capacité « Jamais », outil non rattachable), `unknown_reference`.
   */
  alwaysAllow(
    agentId: Id,
    tool: string,
    skill?: string,
  ): Promise<Result<AlwaysAllowed, OrganisationApiFailure>>;
  /** Renvoie un agent ; refus `agent_has_open_tasks` (tâche à faire ou en cours) ou `not_found`. */
  dismissAgent(agentId: Id): Promise<Result<void, OrganisationApiFailure>>;
  /** Toutes les tâches, dans l'ordre de création (le serveur les pagine : l'adapter les rassemble). */
  listTasks(): Promise<Result<TaskList, OrganisationApiFailure>>;
  /**
   * Livrables des agents (#124) : une page de métadonnées filtrée (galerie, fiche d'un agent,
   * résultat d'une tâche). Le contenu des fichiers ne passe jamais par l'API : il se lit sur
   * l'ordinateur, par le bridge.
   */
  listDeliverables(
    filters: DeliverableFilters,
  ): Promise<Result<DeliverablePage, OrganisationApiFailure>>;
  /** Crée une tâche (Backlog sans agent, À faire avec un agent) ; refus `unknown_reference`, `agent_not_in_office`, `invalid`. */
  createTask(request: TaskCreationRequest): Promise<Result<TaskView, OrganisationApiFailure>>;
  /** Modifie le titre et/ou la description (Backlog ou À faire) ; refus `task_not_editable`, `not_found`, `invalid`. */
  updateTask(
    taskId: Id,
    changes: Partial<TaskDraft>,
  ): Promise<Result<TaskView, OrganisationApiFailure>>;
  /**
   * Confie la tâche à un agent de son bureau : Backlog → À faire (ou changement d'agent d'une tâche à
   * faire). Refus : `agent_not_in_office`, `unknown_reference`, `task_claimed`, `task_in_progress`,
   * `task_not_editable`, `not_found`.
   */
  assignTask(taskId: Id, agentId: Id): Promise<Result<TaskView, OrganisationApiFailure>>;
  /**
   * Confie la tâche à un groupe de son bureau (#416) : le premier membre libre la prendra. Mêmes
   * refus qu'`assignTask`, et `invalid` (champ `groupId`) si le groupe est vide.
   */
  assignTaskToGroup(taskId: Id, groupId: Id): Promise<Result<TaskView, OrganisationApiFailure>>;
  /**
   * Retire l'agent ou le groupe d'une tâche à faire : elle retourne dans le Backlog. Refus : `task_claimed`
   * (envoyée à l'ordinateur à l'instant), `task_in_progress` (en cours ou tourne ailleurs),
   * `invalid_transition` (déjà dans le Backlog), `task_not_editable`, `not_found`.
   */
  unassignTask(taskId: Id): Promise<Result<TaskView, OrganisationApiFailure>>;
  /**
   * Applique la décision du CEO : la tâche (confiée au CEO) passe dans le bureau de l'agent choisi
   * et lui est attribuée ; idempotent. Refus : `task_not_with_ceo`, `task_not_editable`,
   * `unknown_reference` (agent), `invalid`, `agent_not_in_office`, `not_found`.
   */
  assignTaskFromCeo(
    taskId: Id,
    request: CeoAssignmentRequest,
  ): Promise<Result<TaskView, OrganisationApiFailure>>;
  /**
   * L'équipe parmi laquelle le CEO choisit, au format de `ceo.decide.team` (sans le CEO ni les
   * agents sans bureau ; peut être vide).
   */
  listCeoTeam(): Promise<Result<readonly CeoTeamMember[], OrganisationApiFailure>>;
  /** Valide, redemande, remet à faire ou relance ; refus `invalid_transition` (message affichable), `invalid`, `not_found`. */
  changeTaskStatus(
    taskId: Id,
    change: TaskStatusChange,
  ): Promise<Result<TaskView, OrganisationApiFailure>>;
  /**
   * Répond à la question d'un agent, ce qui relance la tâche ; refus `question_not_pending` (déjà
   * répondue, ou remplacée par une autre), `invalid`, `not_found`.
   */
  answerQuestion(
    taskId: Id,
    request: QuestionAnswerRequest,
  ): Promise<Result<TaskView, OrganisationApiFailure>>;
  /** Toutes les questions en attente (#262), la plus ancienne d'abord. */
  listPendingQuestions(): Promise<Result<readonly PendingQuestionItem[], OrganisationApiFailure>>;
  /** Supprime une tâche (pas en cours) ; refus `task_in_progress`, `task_claimed`, `not_found`. */
  deleteTask(taskId: Id): Promise<Result<void, OrganisationApiFailure>>;
  /**
   * Relaie au serveur un `task.*` reçu du bridge (`started`, `completed`, `failed`, `question`,
   * `rejected`).
   * L'application est idempotente côté serveur : `ignored` pour un doublon ou une exécution ancienne.
   */
  relayLifecycleEvent(
    event: TaskLifecycleEvent,
  ): Promise<Result<{ readonly outcome: "applied" | "ignored" }, OrganisationApiFailure>>;
  /**
   * Demande au serveur de réserver les tâches à envoyer au bridge (au plus `capacity`, une par
   * agent) et renvoie leurs affectations, prêtes pour `task.assign`. Aucune tâche : liste vide.
   */
  claimTasks(
    capacity: number,
    alive?: readonly AliveSession[],
  ): Promise<Result<readonly TaskAssignment[], OrganisationApiFailure>>;
  /**
   * Reprend une tâche en pause (#423) : le serveur prend la place et renvoie la configuration actuelle de
   * l'agent, prête pour `task.resume`. Refus : `task_not_paused`, `no_free_seat`, `agent_not_in_office`,
   * `not_found`.
   */
  resumeTask(taskId: Id, capacity: number): Promise<Result<TaskResumption, OrganisationApiFailure>>;
  /**
   * Rapporte les sessions vivantes du bridge ; le serveur déclare perdues les tâches en cours qui
   * n'y figurent plus (délai de grâce compris) et renvoie leurs identifiants.
   */
  reconcile(
    alive: readonly ReportedSession[],
  ): Promise<Result<{ readonly lost: readonly Id[] }, OrganisationApiFailure>>;
}
