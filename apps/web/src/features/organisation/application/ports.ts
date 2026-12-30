import type { AgentConversation, AgentMessage } from "../domain/agent-conversation";
import type { Id } from "@open-space/shared/domain";
import type { ActivityEntry } from "../domain/activity";
import type { Agent } from "../domain/agent";
import type { AgentGroup } from "../domain/agent-group";
import type { BreakRoom } from "../domain/break-room";
import type { Company } from "../domain/company";
import type { DeliverableKind } from "@open-space/shared/domain";
import type { TaskDeliverable } from "../domain/deliverable";
import type { Conversation, ConversationMessage } from "../domain/conversation";
import type { CustomProfile } from "../domain/custom-profile";
import type { Office } from "../domain/office";
import type { Routine, RoutineSkip } from "../domain/routine";
import type { Task, TaskStatus } from "../domain/task";
import type { ToolRef } from "../domain/tool";
import type { Workflow } from "../domain/workflow";
import type { WorkflowRun } from "../domain/workflow-run";

/**
 * Stockage cloisonné par entreprise : `forCompany` renvoie l'unité de travail d'UNE entreprise.
 * Tous ses dépôts ne lisent et n'écrivent que les données de cette entreprise (filtre
 * `company_id` en base) : un identifiant d'une autre entreprise est simplement introuvable. Les cas
 * d'usage reçoivent cette unité de travail déjà liée à l'entreprise de l'utilisateur courant.
 */
export interface OrganisationStore {
  forCompany(companyId: Id): OrganisationUnitOfWork;
}

/** Unité de travail des entreprises (hors cloisonnement : on y retrouve l'entreprise d'un compte). */
export interface CompanyUnitOfWork {
  run<T>(work: (tx: CompanyTransaction) => Promise<T>): Promise<T>;
}

export interface CompanyTransaction {
  companies: CompanyRepository;
  /**
   * Dépôts de bureaux et d'agents d'UNE entreprise, dans cette même transaction : la fondation d'une
   * entreprise (`FoundCompany`) écrit l'entreprise, le bureau du CEO et le CEO tout ou rien.
   */
  inCompany(companyId: Id): Pick<OrganisationTransaction, "offices" | "agents">;
}

export interface CompanyRepository {
  get(id: Id): Promise<Company | null>;
  /**
   * Lecture avec verrou de la ligne, tenu jusqu'à la fin de la transaction. `save` réécrit toute
   * l'entreprise : sans lui, un renommage concurrent annulerait un réglage à peine enregistré.
   */
  getForUpdate(id: Id): Promise<Company | null>;
  /** L'entreprise d'un utilisateur (au plus une : contrainte d'unicité). */
  findByOwner(userId: string): Promise<Company | null>;
  /** Nombre total d'entreprises (héritée comprise). */
  count(): Promise<number>;
  /** L'entreprise héritée, sans propriétaire (au plus une : contrainte d'unicité). */
  findUnowned(): Promise<Company | null>;
  /**
   * Sérialise les résolutions de compte concurrentes : verrou exclusif (global) tenu jusqu'à la fin
   * de la transaction. « Premier compte à se connecter » et « une seule entreprise par compte » se
   * lisent sur plusieurs lignes : sans verrou, deux premières connexions simultanées pourraient
   * rattacher deux fois l'entreprise héritée.
   */
  lockResolution(): Promise<void>;
  /** Insertion ou mise à jour. */
  save(company: Company): Promise<void>;
}

/** Unité de travail : tout est validé, ou rien. Les adapters (Drizzle, mémoire) l'implémentent. */
export interface OrganisationUnitOfWork {
  /** Exécute `work` dans une transaction : tout est validé, ou rien (erreur levée = annulation). */
  run<T>(work: (tx: OrganisationTransaction) => Promise<T>): Promise<T>;
}

export interface OrganisationTransaction {
  offices: OfficeRepository;
  breakRooms: BreakRoomRepository;
  agents: AgentRepository;
  agentGroups: AgentGroupRepository;
  customProfiles: CustomProfileRepository;
  workflows: WorkflowRepository;
  workflowRuns: WorkflowRunRepository;
  routines: RoutineRepository;
  tasks: TaskRepository;
  activity: ActivityLogRepository;
  tools: CompanyToolRepository;
  deliverables: DeliverableRepository;
  conversations: ConversationRepository;
  conversationMessages: ConversationMessageRepository;
  agentConversations: AgentConversationRepository;
  agentLimit: AgentLimitReader;
}

/**
 * Lecture du nombre maximal d'agents au travail de l'entreprise courante (#409), et de rien d'autre :
 * le réglage s'écrit par `CompanyRepository`. À lire sous `tasks.lockDispatch()`.
 */
export interface AgentLimitReader {
  get(): Promise<number>;
}

/**
 * Levée par `OfficeRepository.save` quand deux bureaux occuperaient le même emplacement (contrainte
 * d'unicité). Filet : le cas d'usage choisit déjà un emplacement libre sous le verrou de création,
 * il la traduit en erreur métier `slot_taken`.
 */
export class SlotTakenError extends Error {
  constructor() {
    super("Emplacement déjà occupé par un autre bureau.");
    this.name = "SlotTakenError";
  }
}

/**
 * Levée par `OfficeRepository.save` quand une entreprise recevrait un second bureau du CEO (index
 * unique partiel). Filet : le domaine (`openCeoOffice`) le refuse déjà ; seule une fondation
 * concurrente peut l'atteindre. Traduite en erreur métier `ceo_office_exists`.
 */
export class CeoOfficeExistsError extends Error {
  constructor() {
    super("Cette entreprise a déjà un bureau du CEO.");
    this.name = "CeoOfficeExistsError";
  }
}

/**
 * Levée par `AgentRepository.save` quand l'entreprise aurait deux agents du même profil (index
 * unique partiel `agents_company_profile_unique`, #299). Filet des embauches simultanées dans deux
 * bureaux (deux verrous de bureau différents) : `HireAgent` la traduit en `profile_already_hired`.
 */
export class ProfileAlreadyHiredError extends Error {
  constructor() {
    super("Ce profil est déjà embauché dans votre entreprise.");
    this.name = "ProfileAlreadyHiredError";
  }
}

export interface OfficeRepository {
  get(id: Id): Promise<Office | null>;
  /** Verrou exclusif sur la ligne jusqu'à la fin de la transaction (SELECT … FOR UPDATE). */
  getForUpdate(id: Id): Promise<Office | null>;
  /**
   * Sérialise les créations de bureau concurrentes d'UNE entreprise : verrou exclusif tenu jusqu'à
   * la fin de la transaction (clé propre à l'entreprise : deux entreprises ne se bloquent jamais). Une contrainte ne peut pas exprimer « au plus un bureau » (il y en a plusieurs
   * légitimement) : le seed s'en sert pour que « aucun bureau n'existe » reste vrai jusqu'à son
   * commit.
   */
  lockCreation(): Promise<void>;
  /** Ordre de création. */
  list(): Promise<Office[]>;
  count(): Promise<number>;
  /**
   * Insertion ou mise à jour ; lève `SlotTakenError` si l'emplacement est pris par un autre bureau,
   * `CeoOfficeExistsError` si l'entreprise a déjà un autre bureau du CEO.
   * La transaction de l'appelant reste utilisable après cette erreur (l'écriture est isolée).
   */
  save(office: Office): Promise<void>;
  /** Supprime aussi les groupes d'agents du bureau (#413). */
  delete(id: Id): Promise<void>;
}

/** La salle de pause de l'entreprise (#250) : au plus une. Écritures sous `OfficeRepository.lockCreation`. */
export interface BreakRoomRepository {
  get(): Promise<BreakRoom | null>;
  /** Insertion seule : lève une erreur si l'entreprise en a déjà une (filet de l'invariant du domaine). */
  save(room: BreakRoom): Promise<void>;
  /** Sans effet s'il n'y en a pas. */
  delete(): Promise<void>;
}

export interface AgentRepository {
  get(id: Id): Promise<Agent | null>;
  getForUpdate(id: Id): Promise<Agent | null>;
  /**
   * Sérialise les créations qui exigent un nom libre dans toute l'entreprise (#444) : verrou
   * exclusif (clé propre à l'entreprise) tenu jusqu'à la fin de la transaction. « Aucun agent ne
   * porte ce nom » se lit sur plusieurs bureaux : le verrou d'un bureau ne suffit pas. Ordre des
   * verrous : noms, puis outils, puis lignes (bureau, agent).
   */
  lockNames(): Promise<void>;
  /** `officeId: null` = agents sans bureau ; absent = tous. */
  list(filter?: { officeId?: Id | null }): Promise<Agent[]>;
  countByOffice(officeId: Id): Promise<number>;
  /** Lève `ProfileAlreadyHiredError` si un autre agent de l'entreprise vient déjà du même profil. */
  save(agent: Agent): Promise<void>;
  /**
   * Les tâches de l'agent gardent leur existence, leur `agentId` passe à `null` ; il quitte ses
   * groupes (#413).
   */
  delete(id: Id): Promise<void>;
}

/**
 * Groupes d'agents (#413). Toute écriture se fait sous `TaskRepository.lockDispatch` : la répartition
 * lira les groupes sous ce verrou. Filets de la base : nom unique par bureau, bureau et membres de la
 * même entreprise. Que les membres soient du bureau est vérifié par le domaine.
 */
export interface AgentGroupRepository {
  get(id: Id): Promise<AgentGroup | null>;
  /** Ordre de création. */
  listByOffice(officeId: Id): Promise<AgentGroup[]>;
  /** Tous les groupes de l'entreprise, dans l'ordre de création. */
  list(): Promise<AgentGroup[]>;
  /** Insertion ou mise à jour, membres compris (remplacés, dans l'ordre de `memberIds`). */
  save(group: AgentGroup): Promise<void>;
  /** Retire cet agent de tous ses groupes : il change de bureau. */
  removeAgent(agentId: Id): Promise<void>;
  /** Une tâche qui désigne encore le groupe le refuse : `TaskRepository.detachGroup` d'abord. */
  delete(id: Id): Promise<void>;
}

/**
 * Outils de l'entreprise (#116) : connecteurs, plugins et navigateur, sans aucun secret. Les accès
 * des bureaux et des agents ne stockent que des identifiants : retirer un outil retire ces
 * identifiants dans la même transaction (cas d'usage `RemoveCompanyTool`).
 */
export interface CompanyToolRepository {
  get(id: string): Promise<ToolRef | null>;
  /** Par identifiant. */
  list(): Promise<ToolRef[]>;
  /** Insertion ou mise à jour. */
  save(tool: ToolRef): Promise<void>;
  /** Sans effet si l'outil n'existe pas. */
  delete(id: string): Promise<void>;
  /**
   * Sérialise les changements d'outils et d'accès d'UNE entreprise : verrou exclusif tenu jusqu'à la
   * fin de la transaction (clé propre à l'entreprise). « Cette sélection est incluse dans celle du
   * niveau supérieur » se lit sur plusieurs lignes : sans verrou, un ajout d'accès et un retrait
   * d'outil simultanés laisseraient un accès vers un outil disparu. Ordre des verrous : outils,
   * puis lignes (bureau, agent).
   */
  lockChanges(): Promise<void>;
}

/** Catalogue personnel de l'entreprise : les profils créés par l'utilisateur. */
export interface CustomProfileRepository {
  /** Ordre de création. */
  list(): Promise<CustomProfile[]>;
  save(profile: CustomProfile): Promise<void>;
}

/**
 * Workflows personnels de l'entreprise (#71). Les workflows par défaut vivent dans le code
 * (`default-workflows.ts`), jamais en base.
 */
export interface WorkflowRepository {
  get(id: Id): Promise<Workflow | null>;
  /** Verrou exclusif sur la ligne jusqu'à la fin de la transaction (SELECT … FOR UPDATE). */
  getForUpdate(id: Id): Promise<Workflow | null>;
  /** Ordre de création. */
  list(): Promise<Workflow[]>;
  /**
   * Le workflow créé par un agent pour cette demande (#213), `null` s'il n'y en a pas : clé
   * d'idempotence de `CreateWorkflowFromAgent`. Une demande ne crée jamais deux workflows (unicité).
   */
  findByAgentRequest(requestId: string): Promise<Workflow | null>;
  /** Workflows créés par un agent depuis cette tâche source, toutes tentatives confondues (#213). */
  countCreatedFromSource(sourceTaskId: Id): Promise<number>;
  /** Insertion ou mise à jour (jamais sur l'identifiant d'une autre entreprise : erreur). */
  save(workflow: Workflow): Promise<void>;
  delete(id: Id): Promise<void>;
}

/**
 * Exécutions de workflow (#73). Au plus une exécution active (`running` ou `paused`) par tâche :
 * `save` d'une seconde lève une erreur (index unique partiel en base). Supprimer la tâche supprime
 * ses exécutions.
 */
export interface WorkflowRunRepository {
  get(id: Id): Promise<WorkflowRun | null>;
  /** L'exécution `running` ou `paused` de la tâche, s'il y en a une. */
  getActiveByTask(taskId: Id): Promise<WorkflowRun | null>;
  /** La plus récente (terminée ou non). */
  latestByTask(taskId: Id): Promise<WorkflowRun | null>;
  /** La plus récente de chacune de ces tâches, en une seule lecture (ordre indifférent ; sans exécution : absente). */
  listLatestByTasks(taskIds: readonly Id[]): Promise<WorkflowRun[]>;
  /** Toutes les exécutions actives de l'entreprise. */
  listActive(): Promise<WorkflowRun[]>;
  /**
   * L'exécution lancée par un agent pour cette demande (#213), `null` s'il n'y en a pas : clé
   * d'idempotence de `StartWorkflowFromAgent` et de `CreateTaskFromAgent` avec workflow. Une
   * demande ne lance jamais deux exécutions (unicité).
   */
  findByAgentRequest(requestId: string): Promise<WorkflowRun | null>;
  /** Exécutions lancées par un agent depuis cette tâche source, terminées comprises (#213). */
  countStartedFromSource(sourceTaskId: Id): Promise<number>;
  /** Insertion ou mise à jour (jamais sur l'identifiant d'une autre entreprise : erreur). */
  save(run: WorkflowRun): Promise<void>;
}

/**
 * Routines (#122) et trace de leurs échéances sautées. Supprimer une routine supprime ses échéances
 * sautées et détache ses tâches (elles survivent, sans lien) ; congédier son agent ou fermer son
 * bureau la supprime. L'unicité (routine, échéance) des tâches est portée par `TaskRepository.save`.
 */
export interface RoutineRepository {
  get(id: Id): Promise<Routine | null>;
  /** Verrou exclusif sur la ligne jusqu'à la fin de la transaction (SELECT … FOR UPDATE). */
  getForUpdate(id: Id): Promise<Routine | null>;
  /** Ordre de création. */
  list(): Promise<Routine[]>;
  /** Routines actives dont la prochaine échéance est arrivée (`nextDueAt <= now`), la plus ancienne d'abord. */
  listDue(now: number): Promise<Routine[]>;
  /** Insertion ou mise à jour (jamais sur l'identifiant d'une autre entreprise : erreur). */
  save(routine: Routine): Promise<void>;
  /**
   * Les routines rangées dans ce bureau (ordre de création) : celles d'un bureau qui ferme, à
   * supprimer ou, pour un agent parti dans un autre bureau, à y rattacher.
   */
  listByOffice(officeId: Id): Promise<Routine[]>;
  /** Les routines confiées à cet agent (ordre de création) : celles d'un agent qu'on congédie. */
  listByAssignedAgent(agentId: Id): Promise<Routine[]>;
  /**
   * Suppression simple : refusée tant qu'une tâche référence la routine (clé étrangère), sans
   * cascade cachée. Le cas d'usage verrouille la routine, appelle `TaskRepository.detachRoutine`,
   * puis supprime ; les échéances sautées partent avec elle.
   */
  delete(id: Id): Promise<void>;
  /** Trace une échéance sautée ; sans effet si cette échéance l'est déjà (idempotent). */
  recordSkip(routineId: Id, skip: RoutineSkip): Promise<void>;
  /**
   * Fusionne un saut consécutif de même raison : la ligne tracée à `previousDueAt` prend
   * l'échéance et le compte de `skip` (l'historique ne grossit pas à chaque échéance manquée).
   */
  mergeSkip(routineId: Id, previousDueAt: number, skip: RoutineSkip): Promise<void>;
  /** La plus récente (par échéance). */
  latestSkip(routineId: Id): Promise<RoutineSkip | null>;
  /** Plus récente d'abord. */
  listSkips(routineId: Id, limit: number): Promise<RoutineSkip[]>;
}

export interface TaskFilter {
  officeId?: Id;
  agentId?: Id;
  groupId?: Id;
  status?: TaskStatus;
  /** Écarte les tâches `done` terminées avant cet instant (archivées, #449). */
  completedSince?: number;
  limit?: number;
  offset?: number;
}

export interface TaskRepository {
  get(id: Id): Promise<Task | null>;
  getForUpdate(id: Id): Promise<Task | null>;
  /**
   * Sérialise les répartitions concurrentes d'UNE entreprise : verrou exclusif (clé propre à
   * l'entreprise, distincte de celui de `OfficeRepository.lockCreation`) tenu jusqu'à la fin de la
   * transaction. « Cette tâche n'est pas
   * réservée » se lit sur plusieurs lignes (tâches de l'agent, capacité) : un verrou de ligne ne
   * suffit pas, deux réservations simultanées pourraient chacune voir l'agent libre. Ordre des
   * verrous : répartition, puis lignes (tâche).
   */
  lockDispatch(): Promise<void>;
  /** Ordre de création ; `limit` / `offset` paginent (tout si `limit` est absent). */
  list(filter?: TaskFilter): Promise<Task[]>;
  /**
   * Tâches créées par une routine (#122), échéance la plus récente d'abord, au plus `limit`.
   * L'unicité (routine, échéance) des exécutions programmées (pas des manuelles) est un filet :
   * `save` d'un doublon lève une erreur.
   */
  listByRoutine(routineId: Id, limit: number): Promise<Task[]>;
  /** Détache toutes les tâches de la routine (elles survivent, sans lien) : avant de la supprimer. */
  detachRoutine(routineId: Id): Promise<void>;
  /** Retire la mention du groupe (#415) de toutes ses tâches : avant de le supprimer. */
  detachGroup(groupId: Id): Promise<void>;
  /**
   * La tâche créée par un agent pour cette demande (#212), `null` s'il n'y en a pas : clé
   * d'idempotence de `CreateTaskFromAgent`. Une demande ne crée jamais deux tâches (unicité).
   */
  findByAgentRequest(requestId: string): Promise<Task | null>;
  /** Tâches créées par un agent depuis cette tâche source, toutes tentatives confondues (#212). */
  countCreatedFromSource(sourceTaskId: Id): Promise<number>;
  /** Tâches dont une question attend une réponse (#262), dans l'ordre de création. */
  listAwaitingAnswer(): Promise<Task[]>;
  /** Tâches `todo` + `in_progress`. */
  countOpenByAgent(agentId: Id): Promise<number>;
  /**
   * Rattache toutes les tâches d'un bureau à un autre, sans leur groupe (propre au bureau quitté).
   * Rien d'autre ne change, `updatedAt` compris.
   */
  moveToOffice(fromOfficeId: Id, toOfficeId: Id): Promise<void>;
  countByOffice(officeId: Id): Promise<number>;
  /**
   * Tâches « engagées » d'un bureau : `in_progress`, ou `todo` avec un agent ou un groupe (a pu
   * être envoyée au bridge). Elles figent le dossier de travail du bureau.
   */
  countEngagedByOffice(officeId: Id): Promise<number>;
  save(task: Task): Promise<void>;
  delete(id: Id): Promise<void>;
}

export interface ActivityLogRepository {
  /** Ni mise à jour ni suppression. */
  append(entry: ActivityEntry): Promise<void>;
  /**
   * Antichronologique (at, id) ; `before` : id d'une entrée, renvoie les strictement plus
   * anciennes (liste vide si l'identifiant est inconnu).
   */
  list(query: {
    officeId?: Id;
    agentId?: Id;
    taskId?: Id;
    before?: Id;
    limit: number;
  }): Promise<ActivityEntry[]>;
}

/** Filtres et page d'une liste de livrables (galerie, fiche d'un agent, résultat d'une tâche). */
export interface DeliverableQuery {
  officeId?: Id;
  agentId?: Id;
  taskId?: Id;
  kind?: DeliverableKind;
  /** Texte cherché (sans casse) dans le titre ou le chemin ; `%` et `_` y sont du texte. */
  text?: string;
  limit: number;
  offset?: number;
}

/**
 * Métadonnées des livrables (#124) : jamais de contenu. Unique par (tâche, chemin) ; supprimer la
 * tâche supprime ses livrables, congédier l'agent vide `agentId`.
 */
export interface DeliverableRepository {
  /**
   * Enregistre ces livrables : un chemin déjà connu pour la tâche est mis à jour (titre, taille,
   * origine) en gardant son identifiant et sa date. Erreur si la tâche, l'agent ou le bureau
   * n'existent pas dans l'entreprise.
   */
  saveAll(deliverables: readonly TaskDeliverable[]): Promise<void>;
  /** Du plus récent au plus ancien (date, puis identifiant). */
  list(query: DeliverableQuery): Promise<TaskDeliverable[]>;
  /** Rattache tous les livrables d'un bureau à un autre ; leur dossier de travail reste figé. */
  moveToOffice(fromOfficeId: Id, toOfficeId: Id): Promise<void>;
}

/**
 * Conversations avec le CEO (#126). Au plus une est ouverte (`endedAt: null`) par entreprise : `save`
 * d'une seconde ouverte lève une erreur (index unique partiel, filet : `lockActivation` sérialise
 * déjà les ouvertures). Les conversations terminées sont conservées.
 */
export interface ConversationRepository {
  get(id: Id): Promise<Conversation | null>;
  /** Verrou exclusif sur la ligne jusqu'à la fin de la transaction (numérote les messages). */
  getForUpdate(id: Id): Promise<Conversation | null>;
  /** La conversation ouverte, s'il y en a une. */
  getActive(): Promise<Conversation | null>;
  /** Idem avec verrou de ligne. */
  getActiveForUpdate(): Promise<Conversation | null>;
  /**
   * Sérialise les ouvertures de conversation d'UNE entreprise : verrou exclusif tenu jusqu'à la fin de
   * la transaction. « Aucune conversation ouverte » ne se lit pas sur une ligne (elle n'existe pas
   * encore) : sans verrou, deux premiers messages simultanés en ouvriraient chacun une.
   */
  lockActivation(): Promise<void>;
  /** Insertion ou mise à jour (jamais sur l'identifiant d'une autre entreprise : erreur). */
  save(conversation: Conversation): Promise<void>;
}

/** Messages des conversations, avec leur proposition de tâche et son sort. Jamais supprimés. */
export interface ConversationMessageRepository {
  get(id: Id): Promise<ConversationMessage | null>;
  /** Verrou exclusif sur la ligne jusqu'à la fin de la transaction : sérialise accepter / refuser. */
  getForUpdate(id: Id): Promise<ConversationMessage | null>;
  /** Insertion ou mise à jour (la décision d'une proposition change ; jamais l'entreprise). */
  save(message: ConversationMessage): Promise<void>;
  /**
   * Du plus récent au plus ancien ; `before` : numéro d'ordre, renvoie les strictement plus anciens
   * (page suivante).
   */
  listBefore(
    conversationId: Id,
    query: { before?: number; limit: number },
  ): Promise<ConversationMessage[]>;
  /** Du plus ancien au plus récent : les messages de numéro strictement supérieur à `afterSeq`. */
  listAfter(conversationId: Id, afterSeq: number): Promise<ConversationMessage[]>;
  /** La réponse du CEO enregistrée pour cette demande dans cette conversation (idempotence), sinon `null`. */
  findByRequestId(conversationId: Id, requestId: string): Promise<ConversationMessage | null>;
  /** Réponses du CEO de numéro strictement supérieur à `afterSeq` (badge des non-lus). */
  countCeoAfter(conversationId: Id, afterSeq: number): Promise<number>;
}

/** Identifiants des entités (UUID v4 en production). */
export interface IdGenerator {
  newId(): Id;
}

/** Instant courant en ms epoch. */
export interface Clock {
  now(): number;
}

/** Marqueur « on a déjà renvoyé vers la connexion » (anti-boucle de redirection, par onglet). */
export interface RedirectMarker {
  has(): boolean;
  set(): void;
  clear(): void;
}

/** Conversations avec les agents (#403), séparées de celle du CEO. */
export interface AgentConversationRepository {
  get(id: Id): Promise<AgentConversation | null>;
  /** Verrou exclusif sur la ligne jusqu'à la fin de la transaction. */
  getForUpdate(id: Id): Promise<AgentConversation | null>;
  /** La conversation ouverte de cet agent. */
  getActive(agentId: Id): Promise<AgentConversation | null>;
  getActiveForUpdate(agentId: Id): Promise<AgentConversation | null>;
  /** Sérialise les ouvertures de conversation d'UN agent (verrou jusqu'à la fin de la transaction). */
  lockActivation(agentId: Id): Promise<void>;
  save(conversation: AgentConversation): Promise<void>;
  /** Supprime la conversation et ses messages. */
  delete(id: Id): Promise<void>;
  /** De la plus récente à la plus ancienne ; `before` : date de création exclue. */
  list(agentId: Id, query: { before?: number; limit: number }): Promise<AgentConversation[]>;
  saveMessage(message: AgentMessage): Promise<void>;
  /** La réponse déjà enregistrée pour cette demande. */
  findReply(conversationId: Id, requestId: string): Promise<AgentMessage | null>;
  /** Du plus récent au plus ancien. */
  listMessagesBefore(
    conversationId: Id,
    query: { before?: number; limit: number },
  ): Promise<AgentMessage[]>;
  /** Du plus ancien au plus récent. */
  listMessagesAfter(conversationId: Id, afterSeq: number): Promise<AgentMessage[]>;
}
