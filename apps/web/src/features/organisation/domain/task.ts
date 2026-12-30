import {
  MAX_TASK_TITLE_LENGTH as SHARED_MAX_TASK_TITLE_LENGTH,
  type Id,
  type Task as SharedTask,
  type TaskFailureReason,
  type TaskRejectionReason,
  type TaskStatus,
  type TaskUsage,
} from "@open-space/shared/domain";
import type { Agent } from "./agent";
import type { AgentGroup } from "./agent-group";
import type { Creation, Timestamps } from "./entity";
import { conflict, invalid, unknownReference, type OrganisationError } from "./errors";
import { ok, type Result } from "./result";

/** Plafond du résultat et du message d'échec ; égal à `MAX_EVENT_TEXT_LENGTH` du protocole. */
export const MAX_TASK_RESULT_LENGTH = 8000;
/** Bornes de la saisie d'une tâche (le formulaire du navigateur les reprend). Titre : noyau partagé (#212). */
export const MAX_TASK_TITLE_LENGTH = SHARED_MAX_TASK_TITLE_LENGTH;
export const MAX_TASK_DESCRIPTION_LENGTH = 20_000;
const MAX_TITLE_LENGTH = MAX_TASK_TITLE_LENGTH;
const MAX_DESCRIPTION_LENGTH = MAX_TASK_DESCRIPTION_LENGTH;
/** Plafond du retour de relecture (`reworkTask`) : refusé au-delà, jamais coupé en silence. */
export const MAX_TASK_FEEDBACK_LENGTH = 2000;

/** Durée de validité d'une réservation (`attempt.claimedAt`) : au-delà, la tâche est de nouveau répartissable. */
export const DISPATCH_LEASE_MS = 30_000;
/**
 * Délai de grâce de la réconciliation : une tâche en cours réservée depuis moins longtemps n'est
 * jamais déclarée perdue (son démarrage a pu ne pas encore figurer dans l'instantané du bridge).
 */
export const RECONCILE_GRACE_MS = 10_000;
/** Message du motif « running_elsewhere » (refus `task_already_running` du bridge). */
export const RUNNING_ELSEWHERE_MESSAGE =
  "La tâche tourne déjà sur l'ordinateur : en attente de sa fin.";
/** Message de l'échec « lost » (session perdue : ordinateur déconnecté). */
export const LOST_SESSION_MESSAGE = "Ordinateur déconnecté : la session a été perdue.";

/**
 * Motif d'un refus : ceux du bridge, plus `invalid_command`, propre au site (le bridge a répondu
 * `error` à une commande qu'il juge invalide ; il n'émet pas ce motif dans le protocole).
 */
export type RejectionReason = TaskRejectionReason | "invalid_command";

export type TaskFailure =
  | { readonly kind: "failed"; readonly reason: TaskFailureReason; readonly message: string }
  | { readonly kind: "rejected"; readonly reason: RejectionReason; readonly message: string }
  /**
   * La session a disparu sans fin relayée (bridge arrêté, ordinateur éteint) : voir `loseTask`.
   * `attemptId` conserve la tentative déclarée perdue : si elle tournait en réalité, son `started`
   * (rejoué au snapshot) la récupère ; aucune autre tentative ne le peut (voir `startTask`).
   */
  | { readonly kind: "lost"; readonly message: string; readonly attemptId?: Id }
  /**
   * Le bridge a refusé une réservation parce que la tâche y tourne déjà (`task_already_running`) :
   * une exécution précédente, dont le `task.started` n'a pas été écrit, est encore vivante. La tâche
   * n'est plus répartissable à l'aveugle ; le prochain `started` / `completed` / `failed` de cette
   * tâche est accepté quelle que soit sa tentative (on adopte l'exécution réelle), et la
   * réconciliation la déclare perdue si aucune session de la tâche est vivante, `RECONCILE_GRACE_MS`
   * après `since` (instant du refus, pas `updatedAt` que toute modification repousse).
   */
  | {
      readonly kind: "running_elsewhere";
      readonly message: string;
      readonly since: number;
    };

/**
 * Tentative d'exécution : réservée par la répartition (`claimedAt`, horloge du serveur), puis adoptée
 * au démarrage. Seuls les événements portant cet identifiant font avancer la tâche.
 */
export interface TaskAttempt {
  readonly id: Id;
  readonly claimedAt: number;
}

/** Statut d'une tâche : celui du noyau partagé, réexporté pour les couches du contexte. */
export type { TaskStatus };

/** Qui a choisi l'agent d'une tâche confiée depuis le bureau du CEO. */
export type CeoDecisionSource = "ceo" | "user";

/**
 * Trace de la décision du CEO (#88) qui a confié la tâche à `agentId` : la justification affichée
 * dans le détail, la consigne reformulée éventuelle (`null` : la description d'origine est
 * conservée) et l'instant de la décision. Posée par `delegateCeoTask`, jamais modifiée ensuite.
 */
export interface TaskCeoDecision {
  readonly agentId: Id;
  readonly reason: string;
  readonly reformulatedPrompt: string | null;
  /** Qui a choisi l'agent : le CEO, ou l'utilisateur à la place de sa proposition. */
  readonly source: CeoDecisionSource;
  readonly decidedAt: number;
}

/**
 * Lien d'une tâche avec la routine (#122) qui l'a créée : `dueAt` est l'échéance matérialisée (clé
 * d'unicité avec la routine : une échéance ne crée jamais deux tâches) ; `manual` : lancée à la main
 * (« Lancer une fois pour essayer »), `dueAt` est alors l'instant du lancement.
 */
export interface TaskRoutineLink {
  readonly routineId: Id;
  readonly dueAt: number;
  readonly manual: boolean;
}

/**
 * Trace d'une tâche créée par un agent (#212) avec `create_task` : l'agent qui l'a créée, sa tâche
 * source (peut avoir été supprimée depuis : aucune clé étrangère), la profondeur de délégation (celle
 * de la source + 1) et le `requestId` de la demande, clé d'idempotence (une demande, une tâche).
 */
export interface TaskCreatedByAgent {
  readonly agentId: Id;
  readonly sourceTaskId: Id;
  readonly depth: number;
  readonly requestId: string;
}

/**
 * Question de l'agent à l'utilisateur (#327) : elle a terminé la tentative `attemptId`, qui l'identifie.
 * Tant qu'elle est là, la tâche reste « en cours » sans aucune session et n'est pas répartie.
 */
export interface PendingQuestion {
  readonly text: string;
  readonly askedAt: number;
  readonly attemptId: Id;
}

/** Une question à laquelle l'utilisateur a répondu (#260) : rappelée à l'agent dans son prompt. */
export interface TaskExchange {
  readonly question: string;
  readonly answer: string;
  readonly askedAt: number;
  readonly answeredAt: number;
}

export type Task = Readonly<SharedTask> &
  Timestamps & {
    /**
     * Groupe d'agents (#415) à qui la tâche est confiée ; `null` : elle est confiée à un agent, ou à
     * personne. `agentId` désigne alors le membre qui l'a prise, `null` tant qu'elle attend. « À
     * faire » veut donc dire : un agent **ou** un groupe.
     */
    readonly groupId: Id | null;
    readonly resultTruncated: boolean;
    readonly failure: TaskFailure | null;
    /** Consommation de la dernière session terminée. */
    readonly usage: TaskUsage | null;
    /** Réservation ou exécution en cours ; `null` quand la tâche n'est confiée à personne. */
    readonly attempt: TaskAttempt | null;
    /** Mise en pause par l'utilisateur (#423, voir `task-pause`) ; toujours `null` sans tentative en cours. */
    readonly pausedAt: number | null;
    /**
     * Retour de la dernière relecture (`reworkTask`) : consigne ajoutée au prompt de la session
     * suivante. Conservé jusqu'à la validation (`approveTask`) ou remplacé au `rework` suivant.
     */
    readonly feedback: string | null;
    /**
     * Résultat que `feedback` commente : copié par `reworkTask` (`result` est effacé au démarrage de
     * la session suivante), conservé tant que `feedback` existe, effacé avec lui par `approveTask`.
     * Toujours `null` quand il n'y a pas de retour.
     */
    readonly reviewedResult: string | null;
    readonly reviewedResultTruncated: boolean;
    /** Question qui attend la réponse de l'utilisateur ; toujours `null` hors de `in_progress`. */
    readonly pendingQuestion: PendingQuestion | null;
    /** Questions déjà répondues, de la plus ancienne à la plus récente (bornées, voir `task-question`). */
    readonly exchanges: readonly TaskExchange[];
    /** Décision du CEO qui a confié la tâche à son agent ; `null` si elle n'est pas passée par lui. */
    readonly ceoDecision: TaskCeoDecision | null;
    /** Routine qui a créé la tâche ; `null` pour une tâche saisie à la main. */
    readonly routine: TaskRoutineLink | null;
    /** Agent qui a créé la tâche pendant une autre tâche (#212) ; `null` pour toute autre origine. */
    readonly createdByAgent: TaskCreatedByAgent | null;
    /**
     * Fin de la tâche (#449), posée par `approveTask` : point de départ du délai d'archivage,
     * insensible aux modifications suivantes. N'a de sens qu'au statut `done` ; une réouverture
     * (#341) devra l'effacer.
     */
    readonly completedAt: number | null;
  };

/** Une tâche terminée depuis plus longtemps quitte la vue courante (#449) ; rien n'est supprimé. */
export const ARCHIVE_DELAY_MS = 24 * 60 * 60 * 1000;

/** Les tâches terminées avant cet instant sont archivées. */
export const archiveCutoff = (now: number): number => now - ARCHIVE_DELAY_MS;

/**
 * Date d'archivage d'une tâche, `null` tant qu'elle est dans la vue courante. Elle se déduit de la
 * fin de la tâche : aucune tâche planifiée ni écriture, l'échéance vaut même application fermée.
 */
export const archivedAt = (
  task: Pick<Task, "status" | "completedAt">,
  now: number,
): number | null =>
  task.status === "done" && task.completedAt !== null && task.completedAt < archiveCutoff(now)
    ? task.completedAt + ARCHIVE_DELAY_MS
    : null;

/** La tâche telle que l'utilisateur la voit : sans la tentative, détail interne de la répartition. */
export type TaskView = Omit<Task, "attempt">;

/** Refus passagers du bridge : la répartition réessaie seule (sinon il faut un `retry`). */
const TRANSIENT_REJECTIONS: readonly RejectionReason[] = ["agent_busy", "capacity_reached"];

/** Refus qui passe tout seul (agent occupé, capacité atteinte). */
export const isTransientRejection = (failure: TaskFailure): boolean =>
  failure.kind === "rejected" && TRANSIENT_REJECTIONS.includes(failure.reason);

/**
 * Session coupée par la limite d'utilisation de Claude (#15) : une remise en attente, pas un échec.
 * La tâche reste à faire sans « Relancer » ; la répartition la confie de nouveau après la remise à
 * zéro (elle est en pause tant que la limite tient, voir `DispatchGate`).
 */
export const isUsageLimitPause = (failure: TaskFailure): boolean =>
  failure.kind === "failed" && failure.reason === "usage_limit";

/** Motif qui se lève seul : refus passager, ou limite d'utilisation atteinte. */
const isSelfClearing = (failure: TaskFailure): boolean =>
  isTransientRejection(failure) || isUsageLimitPause(failure);

/** Motif qui suspend la répartition jusqu'à un `retry` de l'utilisateur. */
export const isBlockingFailure = (failure: TaskFailure): boolean => !isSelfClearing(failure);

/** Réservation active : posée il y a moins de `DISPATCH_LEASE_MS`. */
export const isClaimLive = (task: Pick<Task, "attempt">, now: number): boolean =>
  task.attempt !== null && task.attempt.claimedAt + DISPATCH_LEASE_MS > now;

/** La tâche tourne déjà sur le bridge sous une tentative inconnue du serveur (voir `TaskFailure`). */
export const isRunningElsewhere = (task: Pick<Task, "status" | "failure">): boolean =>
  task.status === "todo" && task.failure?.kind === "running_elsewhere";

/** L'agent attend une réponse : la tâche n'a pas de session, n'occupe ni son agent ni la capacité. */
export const isAwaitingAnswer = (task: Pick<Task, "pendingQuestion">): boolean =>
  task.pendingQuestion !== null;

/** Une session de l'agent tourne ou est en pause (#423) pour cette tâche : elle est à lui, il est pris. */
export const isWorkedOn = (task: Pick<Task, "status" | "pendingQuestion">): boolean =>
  task.status === "in_progress" && !isAwaitingAnswer(task);

type AgentRef = Pick<Agent, "id" | "officeId">;
type GroupRef = Pick<AgentGroup, "id" | "officeId" | "memberIds">;

/** Un groupe sans membre ne ferait jamais la tâche. */
export const EMPTY_GROUP_MESSAGE =
  "Groupe vide : ajoutez un agent ou choisissez un autre destinataire.";

function ensureGroupCanTake(
  task: { readonly officeId: Id },
  group: GroupRef,
): Result<void, OrganisationError> {
  if (group.officeId !== task.officeId) {
    return unknownReference("groupId", "Groupe introuvable dans le bureau de la tâche.");
  }
  return group.memberIds.length === 0 ? invalid("groupId", EMPTY_GROUP_MESSAGE) : ok(undefined);
}

/** Une tâche de groupe rendue à son groupe : n'importe quel membre pourra la prendre. */
export const releaseToGroup = (task: Task): Task =>
  task.groupId === null ? task : { ...task, agentId: null };

export interface TaskDraft {
  readonly title: string;
  readonly description: string;
}

function validateTitle(raw: string): Result<string, OrganisationError> {
  const title = raw.trim();
  if (title.length < 1 || title.length > MAX_TITLE_LENGTH) {
    return invalid("title", `Le titre doit contenir de 1 à ${MAX_TITLE_LENGTH} caractères.`);
  }
  return ok(title);
}

function validateDescription(description: string): Result<string, OrganisationError> {
  return description.length > MAX_DESCRIPTION_LENGTH
    ? invalid(
        "description",
        `La description ne doit pas dépasser ${MAX_DESCRIPTION_LENGTH} caractères.`,
      )
    : ok(description);
}

/**
 * Saisie d'une tâche (création ou modification) : les mêmes règles que `createTask` / `updateTask`,
 * pour que le navigateur refuse avant l'appel ce que le domaine refuserait. Seuls les champs présents
 * sont vérifiés ; le titre est rogné, la description gardée telle quelle.
 */
export function validateTaskDraft<T extends Partial<TaskDraft>>(
  draft: T,
): Result<T, OrganisationError> {
  const checked: { title?: string; description?: string } = {};
  if (draft.title !== undefined) {
    const title = validateTitle(draft.title);
    if (!title.ok) return title;
    checked.title = title.value;
  }
  if (draft.description !== undefined) {
    const description = validateDescription(draft.description);
    if (!description.ok) return description;
    checked.description = description.value;
  }
  return ok({ ...draft, ...checked });
}

function ensureAgentInOffice(
  task: { readonly officeId: Id },
  agent: AgentRef,
): Result<void, OrganisationError> {
  return agent.officeId === task.officeId
    ? ok(undefined)
    : conflict("agent_not_in_office", "L'agent n'appartient pas au bureau de la tâche.");
}

function ensureEditable(task: Task): Result<void, OrganisationError> {
  return task.status === "backlog" || task.status === "todo"
    ? ok(undefined)
    : conflict(
        "task_not_editable",
        "La tâche n'est modifiable que lorsqu'elle est dans le backlog ou à faire.",
      );
}

/**
 * Crée une tâche. Sans agent ni groupe, elle est dans le backlog (notée, jamais envoyée au bridge) ;
 * avec un agent ou un groupe (#415) du même bureau, elle est à faire.
 */
export function createTask(
  { id, now }: Creation,
  input: TaskDraft & { readonly officeId: Id },
  agent: AgentRef | null,
  group: GroupRef | null = null,
): Result<Task, OrganisationError> {
  const title = validateTitle(input.title);
  if (!title.ok) return title;
  const description = validateDescription(input.description);
  if (!description.ok) return description;
  if (agent) {
    const placed = ensureAgentInOffice(input, agent);
    if (!placed.ok) return placed;
  }
  if (group) {
    const taken = ensureGroupCanTake(input, group);
    if (!taken.ok) return taken;
  }
  return ok({
    id,
    title: title.value,
    description: description.value,
    status: agent || group ? "todo" : "backlog",
    officeId: input.officeId,
    agentId: agent?.id ?? null,
    groupId: group?.id ?? null,
    result: null,
    resultTruncated: false,
    failure: null,
    usage: null,
    attempt: null,
    pausedAt: null,
    feedback: null,
    reviewedResult: null,
    reviewedResultTruncated: false,
    pendingQuestion: null,
    exchanges: [],
    ceoDecision: null,
    routine: null,
    createdByAgent: null,
    completedAt: null,
    createdAt: now,
    updatedAt: now,
  });
}

/** Modifie titre et/ou description (statuts `backlog` et `todo` seulement). */
export function updateTask(
  task: Task,
  changes: Partial<TaskDraft>,
  now: number,
): Result<Task, OrganisationError> {
  const editable = ensureEditable(task);
  if (!editable.ok) return editable;
  let { title, description } = task;
  if (changes.title !== undefined) {
    const checked = validateTitle(changes.title);
    if (!checked.ok) return checked;
    title = checked.value;
  }
  if (changes.description !== undefined) {
    const checked = validateDescription(changes.description);
    if (!checked.ok) return checked;
    description = checked.value;
  }
  return ok({ ...task, title, description, updatedAt: now });
}

/**
 * Une tâche engagée auprès du bridge (réservation active, ou qui tourne déjà ailleurs) a pu partir
 * sous son agent : on ne la supprime pas et on ne change pas son agent.
 */
function ensureNotEngaged(
  task: Task,
  now: number,
  action: string,
): Result<void, OrganisationError> {
  if (isRunningElsewhere(task)) {
    return conflict("task_in_progress", `La tâche tourne déjà sur l'ordinateur : ${action}.`);
  }
  return isClaimLive(task, now)
    ? conflict("task_claimed", `La tâche vient d'être envoyée à l'ordinateur : ${action}.`)
    : ok(undefined);
}

/**
 * Affecte un agent du même bureau (`backlog` → `todo`, ou changement d'agent d'une tâche à faire)
 * ou désaffecte avec `null` (`todo` → `backlog`). Désaffecter, ou changer d'agent, efface l'échec
 * de l'ancien agent et sa réservation expirée. Refusé pour une tâche en cours, en relecture ou
 * terminée, et pour une tâche à faire dont la réservation est active ou qui tourne ailleurs.
 */
export function assignTask(
  task: Task,
  agent: AgentRef | null,
  now: number,
): Result<Task, OrganisationError> {
  const free = ensureAssignable(task, agent === null, now);
  if (!free.ok) return free;
  if (agent === null) {
    return ok({
      ...withoutPreviousRun(task, now),
      status: "backlog",
      agentId: null,
      groupId: null,
      updatedAt: now,
    });
  }
  const placed = ensureAgentInOffice(task, agent);
  if (!placed.ok) return placed;
  const changed = task.agentId !== agent.id || task.groupId !== null;
  return ok({
    ...(changed ? withoutPreviousRun(task, now) : task),
    status: "todo",
    agentId: agent.id,
    groupId: null,
    updatedAt: now,
  });
}

/**
 * Confie la tâche à un groupe de son bureau (#415), aux mêmes conditions que `assignTask` : le
 * premier membre libre la prendra. Un groupe vide est refusé.
 */
export function assignTaskToGroup(
  task: Task,
  group: GroupRef,
  now: number,
): Result<Task, OrganisationError> {
  const free = ensureAssignable(task, false, now);
  if (!free.ok) return free;
  const taken = ensureGroupCanTake(task, group);
  if (!taken.ok) return taken;
  return ok({
    ...withoutPreviousRun(task, now),
    status: "todo",
    agentId: null,
    groupId: group.id,
    updatedAt: now,
  });
}

/** Le destinataire d'une tâche ne change que dans le backlog ou à faire, hors du bridge. */
function ensureAssignable(
  task: Task,
  unassign: boolean,
  now: number,
): Result<void, OrganisationError> {
  if (task.status === "in_progress") {
    return conflict(
      "task_in_progress",
      "Une tâche en cours reste confiée à son agent : on ne peut ni le retirer ni le changer.",
    );
  }
  if (task.status !== "backlog" && task.status !== "todo") {
    return conflict(
      "task_not_editable",
      "L'agent d'une tâche ne change que tant qu'elle est dans le backlog ou à faire.",
    );
  }
  if (task.status === "backlog" && unassign) {
    return conflict(
      "invalid_transition",
      "La tâche est déjà dans le backlog : elle n'a pas d'agent à retirer.",
    );
  }
  return ensureNotEngaged(task, now, "son agent ne peut pas changer");
}

/**
 * Un autre agent reprend la tâche : l'échec (ou le refus) de l'ancien ne la suit pas, et sa
 * réservation expirée non plus (une réservation active a déjà été refusée par `ensureNotEngaged`).
 */
function withoutPreviousRun(task: Task, now: number): Task {
  return { ...task, failure: null, attempt: isClaimLive(task, now) ? task.attempt : null };
}

/**
 * Supprimer une tâche : tout statut sauf `in_progress`, et pas pendant une réservation active ni
 * quand elle tourne déjà ailleurs (sa fin serait relayée pour une tâche disparue).
 */
export function ensureTaskDeletable(task: Task, now: number): Result<void, OrganisationError> {
  if (task.status === "in_progress") {
    return conflict("task_in_progress", "Une tâche en cours ne peut pas être supprimée.");
  }
  return ensureNotEngaged(task, now, "elle ne peut pas être supprimée");
}

// --- Machine à états (`in_progress` n'est jamais posé à la main) -----------------------------------

const STATUS_PHRASES: Record<TaskStatus, string> = {
  backlog: "dans le backlog",
  todo: "à faire",
  in_progress: "en cours",
  review: "à valider",
  done: "terminée",
};

export const forbidden = (
  action: string,
  task: Pick<Task, "status">,
): Result<never, OrganisationError> =>
  conflict(
    "invalid_transition",
    `Transition impossible : ${action} (la tâche est ${STATUS_PHRASES[task.status]}).`,
  );

const truncate = (text: string): string => text.slice(0, MAX_TASK_RESULT_LENGTH);

export function validateUsage(
  usage: TaskUsage | null,
): Result<TaskUsage | null, OrganisationError> {
  if (usage === null) return ok(null);
  const valid = Object.values(usage).every((n) => Number.isFinite(n) && n >= 0);
  return valid
    ? ok(usage)
    : invalid("usage", "La consommation doit être composée de nombres finis positifs.");
}

/** Même agent et même tentative : l'événement vient de l'exécution que l'app a confiée. */
export const ownsAttempt = (task: Task, agentId: Id, attemptId: Id): boolean =>
  task.agentId === agentId && task.attempt?.id === attemptId;

/**
 * Une fin est acceptée en cours d'exécution, ou depuis `todo` (réservée) quand le `task.started`
 * n'a jamais été relayé, ou depuis l'état « tourne ailleurs ». `review` et `done` ignorent les fins
 * rejouées.
 */
export const canFinish = (task: Task, agentId: Id, attemptId: Id): boolean =>
  (task.status === "in_progress" || task.status === "todo") &&
  (ownsAttempt(task, agentId, attemptId) ||
    // Tourne ailleurs : la fin est celle de l'exécution réelle, quelle que soit sa tentative.
    (isRunningElsewhere(task) && task.agentId === agentId));

/**
 * Répartition : réserve une tâche à faire (avec agent, sans réservation active) sous une nouvelle
 * tentative. L'état reste `todo` : la tâche ne passe en cours qu'au `task.started` du bridge.
 * `agentId` : le membre choisi pour une tâche de groupe (#415), fixé par la réservation.
 */
export function claimTask(
  task: Task,
  attemptId: Id,
  now: number,
  agentId: Id | null = task.agentId,
): Result<Task, OrganisationError> {
  if (task.status !== "todo" || agentId === null || isClaimLive(task, now)) {
    return forbidden("réserver", task);
  }
  return ok({ ...task, agentId, attempt: { id: attemptId, claimedAt: now }, updatedAt: now });
}

/**
 * Tâche de groupe qui « tourne ailleurs » (#415) : la réservation d'un membre a expiré, un autre l'a
 * reprise et le bridge a refusé car la première session vit toujours. Celui qui la fait tourner
 * devient son agent, pour que son démarrage ou sa fin soient acceptés. Il peut avoir quitté le groupe
 * entre-temps : seul son bureau compte. Sans effet dans tous les autres cas.
 */
export function adoptRunningTask(task: Task, agent: AgentRef | null): Task {
  return task.groupId !== null &&
    isRunningElsewhere(task) &&
    agent !== null &&
    agent.officeId === task.officeId
    ? { ...task, agentId: agent.id }
    : task;
}

/**
 * Un `started` n'est accepté que s'il correspond à ce que le serveur a confié :
 *  - la tâche « tourne ailleurs » : on adopte la tentative réelle, quelle qu'elle soit ;
 *  - la tâche est réservée : seulement pour **sa** tentative (un `started` périmé d'une autre
 *    tentative n'écrase pas une réservation plus récente), et sans motif bloquant ;
 *  - la tâche a été déclarée **perdue** : seulement pour la tentative perdue (elle tournait en
 *    réalité) ; `failed` et les refus ne sont jamais rouverts par un `started` ;
 *  - sans réservation ni motif : jamais (doublon ou événement périmé).
 */
function canStart(task: Task, attemptId: Id): boolean {
  if (isRunningElsewhere(task)) return true;
  if (task.attempt !== null) {
    return task.attempt.id === attemptId && (task.failure === null || isSelfClearing(task.failure));
  }
  return task.failure?.kind === "lost" && task.failure.attemptId === attemptId;
}

/**
 * `task.started` : todo → in_progress (efface les traces de l'exécution précédente). L'agent doit
 * être celui de la tâche ET toujours dans son bureau : sinon la session s'ouvrirait dans le
 * dossier d'un autre bureau. Voir `canStart` pour la tentative acceptée. `claimedAt` repart de
 * l'instant du démarrage, ce qui décale d'autant le délai de grâce de la réconciliation.
 */
export function startTask(
  task: Task,
  agent: AgentRef | null,
  attemptId: Id,
  now: number,
): Result<Task, OrganisationError> {
  if (
    task.status !== "todo" ||
    task.agentId === null ||
    agent === null ||
    task.agentId !== agent.id ||
    agent.officeId !== task.officeId ||
    !canStart(task, attemptId)
  ) {
    return forbidden("démarrer", task);
  }
  return ok({
    ...task,
    status: "in_progress",
    failure: null,
    result: null,
    resultTruncated: false,
    usage: null,
    attempt: { id: attemptId, claimedAt: now },
    pausedAt: null,
    updatedAt: now,
  });
}

/** `task.completed` : in_progress (ou todo réservée) → review, tentative effacée. */
export function completeTask(
  task: Task,
  input: {
    agentId: Id;
    attemptId: Id;
    result: string;
    resultTruncated: boolean;
    usage: TaskUsage;
  },
  now: number,
): Result<Task, OrganisationError> {
  const usage = validateUsage(input.usage);
  if (!usage.ok) return usage;
  if (!canFinish(task, input.agentId, input.attemptId)) return forbidden("terminer", task);
  return ok({
    ...task,
    status: "review",
    result: truncate(input.result),
    resultTruncated: input.resultTruncated || input.result.length > MAX_TASK_RESULT_LENGTH,
    usage: usage.value,
    // La session a abouti : un motif « tourne ailleurs » (ou un refus passager) n'a plus lieu d'être.
    failure: null,
    attempt: null,
    pausedAt: null,
    updatedAt: now,
  });
}

/**
 * `task.failed` : in_progress (ou todo réservée) → todo, l'échec est conservé, tentative effacée. Une
 * tâche de groupe coupée par la limite d'utilisation retourne au groupe ; sur un vrai échec, elle garde
 * son agent jusqu'à « Relancer ».
 */
export function failTask(
  task: Task,
  input: {
    agentId: Id;
    attemptId: Id;
    reason: TaskFailureReason;
    message: string;
    usage: TaskUsage | null;
  },
  now: number,
): Result<Task, OrganisationError> {
  const usage = validateUsage(input.usage);
  if (!usage.ok) return usage;
  if (!canFinish(task, input.agentId, input.attemptId)) return forbidden("échouer", task);
  const failure: TaskFailure = {
    kind: "failed",
    reason: input.reason,
    message: truncate(input.message),
  };
  return ok({
    ...(isSelfClearing(failure) ? releaseToGroup(task) : task),
    status: "todo",
    failure,
    usage: usage.value,
    attempt: null,
    pausedAt: null,
    updatedAt: now,
  });
}

/**
 * `task.rejected` : todo → todo, la réservation est effacée. La tentative doit être celle de la
 * tâche : un second relais du même refus (réservation déjà effacée) est donc ignoré. Le motif est
 * enregistré ; `task_already_running` donne l'état « tourne ailleurs » (`running_elsewhere`) : la
 * tâche tourne déjà sous une autre tentative, elle n'est plus répartissable à l'aveugle. Un refus
 * passager rend une tâche de groupe à son groupe.
 */
export function rejectTask(
  task: Task,
  input: { agentId: Id; attemptId: Id; reason: RejectionReason; message: string },
  now: number,
): Result<Task, OrganisationError> {
  if (task.status !== "todo" || !ownsAttempt(task, input.agentId, input.attemptId)) {
    return forbidden("refuser", task);
  }
  const failure: TaskFailure =
    input.reason === "task_already_running"
      ? { kind: "running_elsewhere", message: RUNNING_ELSEWHERE_MESSAGE, since: now }
      : { kind: "rejected", reason: input.reason, message: truncate(input.message) };
  const kept = isSelfClearing(failure) ? releaseToGroup(task) : task;
  return ok({ ...kept, failure, attempt: null, updatedAt: now });
}

/**
 * Utilisateur : review → done (terminal). Le retour de relecture a rempli son rôle : il est effacé.
 */
export function approveTask(task: Task, now: number): Result<Task, OrganisationError> {
  return task.status === "review"
    ? ok({
        ...task,
        status: "done",
        completedAt: now,
        feedback: null,
        reviewedResult: null,
        reviewedResultTruncated: false,
        updatedAt: now,
      })
    : forbidden("approuver", task);
}

export function validateFeedback(
  raw: string | null | undefined,
): Result<string | null, OrganisationError> {
  const feedback = raw?.trim() ?? "";
  if (feedback.length > MAX_TASK_FEEDBACK_LENGTH) {
    return invalid(
      "feedback",
      `Le retour de relecture ne doit pas dépasser ${MAX_TASK_FEEDBACK_LENGTH} caractères.`,
    );
  }
  return ok(feedback === "" ? null : feedback);
}

/**
 * Utilisateur : review → todo avec un retour de relecture facultatif (rogné ; vide = aucun) qui
 * remplace le précédent. Le résultat est conservé (effacé au démarrage) et copié dans `reviewedResult`
 * quand il y a un retour : c'est lui que le prompt de la relance rappelle. Si l'agent de la tâche
 * n'est plus dans le bureau de la tâche (déplacé ou renvoyé pendant la relecture), elle n'a plus
 * d'agent : elle retourne dans le backlog, ou à son groupe (#415).
 */
export function reworkTask(
  task: Task,
  agent: AgentRef | null,
  now: number,
  feedback?: string | null,
): Result<Task, OrganisationError> {
  if (task.status !== "review") return forbidden("reprendre", task);
  const checked = validateFeedback(feedback);
  if (!checked.ok) return checked;
  const stillInOffice =
    agent !== null &&
    task.agentId !== null &&
    agent.id === task.agentId &&
    agent.officeId === task.officeId;
  return ok({
    ...task,
    status: stillInOffice || task.groupId !== null ? "todo" : "backlog",
    agentId: stillInOffice ? task.agentId : null,
    feedback: checked.value,
    // Le retour commente le résultat relu : sans retour, rien à rappeler à l'agent.
    reviewedResult: checked.value === null ? null : task.result,
    reviewedResultTruncated: checked.value === null ? false : task.resultTruncated,
    updatedAt: now,
  });
}

/**
 * Utilisateur : in_progress → todo (sortie de secours si la fin de session n'a pas été relayée).
 * Si la session tourne en réalité encore sur le bridge, la répartition suivante est refusée par lui
 * (`task_already_running`) et la tâche passe en « tourne ailleurs » : pas de double exécution.
 * Une question en attente est abandonnée : la tâche repart sans réponse.
 */
export function resetTask(task: Task, now: number): Result<Task, OrganisationError> {
  return task.status === "in_progress"
    ? ok({
        ...releaseToGroup(task),
        status: "todo",
        attempt: null,
        pausedAt: null,
        pendingQuestion: null,
        updatedAt: now,
      })
    : forbidden("remettre à faire", task);
}

/**
 * Réconciliation : in_progress (ou « tourne ailleurs ») → todo, la session a disparu sans fin relayée. La tâche garde un
 * échec « lost » (il faut un `retry` avant une nouvelle répartition) et sa tentative est effacée :
 * une fin tardive de l'ancienne exécution sera ignorée.
 */
export function loseTask(task: Task, now: number): Result<Task, OrganisationError> {
  return task.status === "in_progress" || isRunningElsewhere(task)
    ? ok({
        ...task,
        status: "todo",
        attempt: null,
        pausedAt: null,
        failure: {
          kind: "lost",
          message: LOST_SESSION_MESSAGE,
          ...(task.attempt !== null && { attemptId: task.attempt.id }),
        },
        updatedAt: now,
      })
    : forbidden("déclarer perdue", task);
}

/**
 * Utilisateur : efface le motif d'une tâche à faire en échec, perdue ou refusée de façon bloquante,
 * ce qui la rend de nouveau répartissable. Une tâche de groupe retourne au groupe.
 */
export function retryTask(task: Task, now: number): Result<Task, OrganisationError> {
  return task.status === "todo" &&
    task.failure !== null &&
    isBlockingFailure(task.failure) &&
    !isRunningElsewhere(task)
    ? ok({ ...releaseToGroup(task), failure: null, updatedAt: now })
    : forbidden("relancer", task);
}

/** Session vivante côté bridge : son `taskId` et son `attemptId`, tels que le bridge les rapporte. */
export interface AliveSession {
  readonly taskId: Id;
  readonly attemptId: Id;
}

/** Session rapportée par le bridge pour la réconciliation : au travail, ou en pause (#423). */
export interface ReportedSession extends AliveSession {
  readonly paused?: boolean;
}

/**
 * Une tâche en cours est **perdue** quand le bridge ne la rapporte pas (même tâche, même tentative)
 * et qu'elle est réservée depuis plus de `RECONCILE_GRACE_MS` (horloge du serveur). Sans tentative
 * (ligne antérieure à la migration), l'ancienneté se mesure à `updatedAt`.
 *
 * Une tâche « qui tourne ailleurs » n'a pas de tentative connue : elle est perdue si **aucune**
 * session de cette tâche (quelle que soit la tentative) n'est vivante, `RECONCILE_GRACE_MS` après
 * le refus (`failure.since`, que les autres modifications de la tâche ne repoussent pas).
 */
export function isSessionLost(task: Task, alive: readonly AliveSession[], now: number): boolean {
  if (task.failure?.kind === "running_elsewhere") {
    if (alive.some((session) => session.taskId === task.id)) return false;
    return now - task.failure.since > RECONCILE_GRACE_MS;
  }
  // En attente d'une réponse (#327) : il n'y a pas de session à perdre.
  if (!isWorkedOn(task)) return false;
  const isAlive = alive.some(
    (session) => session.taskId === task.id && session.attemptId === task.attempt?.id,
  );
  if (isAlive) return false;
  const since = task.attempt?.claimedAt ?? task.updatedAt;
  return now - since > RECONCILE_GRACE_MS;
}
