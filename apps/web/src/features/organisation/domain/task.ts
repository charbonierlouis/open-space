import type {
  Id,
  Task as SharedTask,
  TaskFailureReason,
  TaskRejectionReason,
  TaskUsage,
} from "@open-space/shared/domain";
import type { Agent } from "./agent";
import type { Creation, Timestamps } from "./entity";
import { conflict, invalid, type OrganisationError } from "./errors";
import { ok, type Result } from "./result";

/** Plafond du résultat et du message d'échec ; égal à `MAX_EVENT_TEXT_LENGTH` du protocole. */
export const MAX_TASK_RESULT_LENGTH = 8000;
const MAX_TITLE_LENGTH = 200;
const MAX_DESCRIPTION_LENGTH = 20_000;

/** Durée de validité d'une réservation (`attempt.claimedAt`) : au-delà, la tâche est de nouveau répartissable. */
export const DISPATCH_LEASE_MS = 30_000;
/**
 * Délai de grâce de la réconciliation : une tâche en cours réservée depuis moins longtemps n'est
 * jamais déclarée perdue (son démarrage a pu ne pas encore figurer dans l'instantané du bridge).
 */
export const RECONCILE_GRACE_MS = 10_000;
/** Message de l'échec « lost » (session perdue : ordinateur déconnecté). */
export const LOST_SESSION_MESSAGE = "Ordinateur déconnecté : la session a été perdue.";

export type TaskFailure =
  | { readonly kind: "failed"; readonly reason: TaskFailureReason; readonly message: string }
  | { readonly kind: "rejected"; readonly reason: TaskRejectionReason; readonly message: string }
  /** La session a disparu sans fin relayée (bridge arrêté, ordinateur éteint) : voir `loseTask`. */
  | { readonly kind: "lost"; readonly message: string };

/**
 * Tentative d'exécution : réservée par la répartition (`claimedAt`, horloge du serveur), puis adoptée
 * au démarrage. Seuls les événements portant cet identifiant font avancer la tâche.
 */
export interface TaskAttempt {
  readonly id: Id;
  readonly claimedAt: number;
}

export type Task = Readonly<SharedTask> &
  Timestamps & {
    readonly resultTruncated: boolean;
    readonly failure: TaskFailure | null;
    /** Consommation de la dernière session terminée. */
    readonly usage: TaskUsage | null;
    /** Réservation ou exécution en cours ; `null` quand la tâche n'est confiée à personne. */
    readonly attempt: TaskAttempt | null;
  };

/** Refus passagers du bridge : la répartition réessaie seule (sinon il faut un `retry`). */
const TRANSIENT_REJECTIONS: readonly TaskRejectionReason[] = ["agent_busy", "capacity_reached"];

/** Refus qui passe tout seul (agent occupé, capacité atteinte). */
export const isTransientRejection = (failure: TaskFailure): boolean =>
  failure.kind === "rejected" && TRANSIENT_REJECTIONS.includes(failure.reason);

/** Motif qui suspend la répartition jusqu'à un `retry` de l'utilisateur. */
export const isBlockingFailure = (failure: TaskFailure): boolean => !isTransientRejection(failure);

/** Réservation active : posée il y a moins de `DISPATCH_LEASE_MS`. */
export const isClaimLive = (task: Pick<Task, "attempt">, now: number): boolean =>
  task.attempt !== null && task.attempt.claimedAt + DISPATCH_LEASE_MS > now;

type AgentRef = Pick<Agent, "id" | "officeId">;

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

function ensureAgentInOffice(
  task: { readonly officeId: Id },
  agent: AgentRef,
): Result<void, OrganisationError> {
  return agent.officeId === task.officeId
    ? ok(undefined)
    : conflict("agent_not_in_office", "L'agent n'appartient pas au bureau de la tâche.");
}

function ensureTodo(task: Task): Result<void, OrganisationError> {
  return task.status === "todo"
    ? ok(undefined)
    : conflict("task_not_editable", "La tâche n'est modifiable que lorsqu'elle est à faire.");
}

/** Crée une tâche à faire, éventuellement affectée à un agent du même bureau. */
export function createTask(
  { id, now }: Creation,
  input: TaskDraft & { readonly officeId: Id },
  agent: AgentRef | null,
): Result<Task, OrganisationError> {
  const title = validateTitle(input.title);
  if (!title.ok) return title;
  const description = validateDescription(input.description);
  if (!description.ok) return description;
  if (agent) {
    const placed = ensureAgentInOffice(input, agent);
    if (!placed.ok) return placed;
  }
  return ok({
    id,
    title: title.value,
    description: description.value,
    status: "todo",
    officeId: input.officeId,
    agentId: agent?.id ?? null,
    result: null,
    resultTruncated: false,
    failure: null,
    usage: null,
    attempt: null,
    createdAt: now,
    updatedAt: now,
  });
}

/** Modifie titre et/ou description (statut `todo` seulement). */
export function updateTask(
  task: Task,
  changes: Partial<TaskDraft>,
  now: number,
): Result<Task, OrganisationError> {
  const editable = ensureTodo(task);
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

/** Affecte (ou désaffecte avec `null`) un agent du même bureau (statut `todo` seulement). */
export function assignTask(
  task: Task,
  agent: AgentRef | null,
  now: number,
): Result<Task, OrganisationError> {
  const editable = ensureTodo(task);
  if (!editable.ok) return editable;
  if (agent) {
    const placed = ensureAgentInOffice(task, agent);
    if (!placed.ok) return placed;
  }
  return ok({ ...task, agentId: agent?.id ?? null, updatedAt: now });
}

/** Supprimer une tâche : tout statut sauf `in_progress`. */
export function ensureTaskDeletable(task: Task): Result<void, OrganisationError> {
  return task.status === "in_progress"
    ? conflict("task_in_progress", "Une tâche en cours ne peut pas être supprimée.")
    : ok(undefined);
}

// --- Machine à états (`in_progress` n'est jamais posé à la main) -----------------------------------

const forbidden = (action: string): Result<never, OrganisationError> =>
  conflict("invalid_transition", `Transition impossible : ${action}.`);

const truncate = (text: string): string => text.slice(0, MAX_TASK_RESULT_LENGTH);

function validateUsage(usage: TaskUsage | null): Result<TaskUsage | null, OrganisationError> {
  if (usage === null) return ok(null);
  const valid = Object.values(usage).every((n) => Number.isFinite(n) && n >= 0);
  return valid
    ? ok(usage)
    : invalid("usage", "La consommation doit être composée de nombres finis positifs.");
}

/** Même agent et même tentative : l'événement vient de l'exécution que l'app a confiée. */
const ownsAttempt = (task: Task, agentId: Id, attemptId: Id): boolean =>
  task.agentId === agentId && task.attempt?.id === attemptId;

/**
 * Une fin est acceptée en cours d'exécution, ou depuis `todo` (réservée) quand le `task.started`
 * n'a jamais été relayé. `review` et `done` ignorent les fins rejouées.
 */
const canFinish = (task: Task, agentId: Id, attemptId: Id): boolean =>
  (task.status === "in_progress" || task.status === "todo") &&
  ownsAttempt(task, agentId, attemptId);

/**
 * Répartition : réserve une tâche à faire (avec agent, sans réservation active) sous une nouvelle
 * tentative. L'état reste `todo` : la tâche ne passe en cours qu'au `task.started` du bridge.
 */
export function claimTask(task: Task, attemptId: Id, now: number): Result<Task, OrganisationError> {
  if (task.status !== "todo" || task.agentId === null || isClaimLive(task, now)) {
    return forbidden("réserver");
  }
  return ok({ ...task, attempt: { id: attemptId, claimedAt: now }, updatedAt: now });
}

/**
 * `task.started` : todo → in_progress (efface les traces de l'exécution précédente). L'agent doit
 * être celui de la tâche ET toujours dans son bureau : sinon la session s'ouvrirait dans le
 * dossier d'un autre bureau. La tentative de l'événement est **adoptée**, même si elle diffère de
 * la réservation (l'exécution a bien démarré : c'est elle qui fait foi). `claimedAt` repart de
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
    agent.officeId !== task.officeId
  ) {
    return forbidden("démarrer");
  }
  return ok({
    ...task,
    status: "in_progress",
    failure: null,
    result: null,
    resultTruncated: false,
    usage: null,
    attempt: { id: attemptId, claimedAt: now },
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
  if (!canFinish(task, input.agentId, input.attemptId)) return forbidden("terminer");
  return ok({
    ...task,
    status: "review",
    result: truncate(input.result),
    resultTruncated: input.resultTruncated || input.result.length > MAX_TASK_RESULT_LENGTH,
    usage: usage.value,
    attempt: null,
    updatedAt: now,
  });
}

/** `task.failed` : in_progress (ou todo réservée) → todo, l'échec est conservé, tentative effacée. */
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
  if (!canFinish(task, input.agentId, input.attemptId)) return forbidden("échouer");
  return ok({
    ...task,
    status: "todo",
    failure: { kind: "failed", reason: input.reason, message: truncate(input.message) },
    usage: usage.value,
    attempt: null,
    updatedAt: now,
  });
}

/**
 * `task.rejected` : todo → todo, la réservation est effacée. La tentative doit être celle de la
 * tâche : un second relais du même refus (réservation déjà effacée) est donc ignoré. Le motif est
 * enregistré, sauf `task_already_running` : la tâche tourne déjà sous une autre tentative, ce n'est
 * pas un échec de celle-ci.
 */
export function rejectTask(
  task: Task,
  input: { agentId: Id; attemptId: Id; reason: TaskRejectionReason; message: string },
  now: number,
): Result<Task, OrganisationError> {
  if (task.status !== "todo" || !ownsAttempt(task, input.agentId, input.attemptId)) {
    return forbidden("refuser");
  }
  const failure: TaskFailure | null =
    input.reason === "task_already_running"
      ? task.failure
      : { kind: "rejected", reason: input.reason, message: truncate(input.message) };
  return ok({ ...task, failure, attempt: null, updatedAt: now });
}

function leaveReview(task: Task, status: "done" | "todo", now: number, action: string) {
  return task.status === "review" ? ok({ ...task, status, updatedAt: now }) : forbidden(action);
}

/** Utilisateur : review → done (terminal). */
export const approveTask = (task: Task, now: number): Result<Task, OrganisationError> =>
  leaveReview(task, "done", now, "approuver");

/**
 * Utilisateur : review → todo, le résultat est conservé (effacé au démarrage). Si l'agent de la
 * tâche n'est plus dans le bureau de la tâche (déplacé pendant la relecture), elle est désaffectée.
 */
export function reworkTask(
  task: Task,
  agent: AgentRef | null,
  now: number,
): Result<Task, OrganisationError> {
  const reworked = leaveReview(task, "todo", now, "reprendre");
  if (!reworked.ok) return reworked;
  const stillInOffice =
    agent !== null && agent.id === task.agentId && agent.officeId === task.officeId;
  return ok(stillInOffice ? reworked.value : { ...reworked.value, agentId: null });
}

/** Utilisateur : in_progress → todo (sortie de secours si la fin de session n'a pas été relayée). */
export function resetTask(task: Task, now: number): Result<Task, OrganisationError> {
  return task.status === "in_progress"
    ? ok({ ...task, status: "todo", attempt: null, updatedAt: now })
    : forbidden("remettre à faire");
}

/**
 * Réconciliation : in_progress → todo, la session a disparu sans fin relayée. La tâche garde un
 * échec « lost » (il faut un `retry` avant une nouvelle répartition) et sa tentative est effacée :
 * une fin tardive de l'ancienne exécution sera ignorée.
 */
export function loseTask(task: Task, now: number): Result<Task, OrganisationError> {
  return task.status === "in_progress"
    ? ok({
        ...task,
        status: "todo",
        attempt: null,
        failure: { kind: "lost", message: LOST_SESSION_MESSAGE },
        updatedAt: now,
      })
    : forbidden("déclarer perdue");
}

/**
 * Utilisateur : efface le motif d'une tâche à faire en échec, perdue ou refusée de façon bloquante,
 * ce qui la rend de nouveau répartissable.
 */
export function retryTask(task: Task, now: number): Result<Task, OrganisationError> {
  return task.status === "todo" && task.failure !== null && isBlockingFailure(task.failure)
    ? ok({ ...task, failure: null, updatedAt: now })
    : forbidden("relancer");
}

/** Session vivante côté bridge : son `taskId` et son `attemptId`, tels que le bridge les rapporte. */
export interface AliveSession {
  readonly taskId: Id;
  readonly attemptId: Id;
}

/**
 * Une tâche en cours est **perdue** quand le bridge ne la rapporte pas (même tâche, même tentative)
 * et qu'elle est réservée depuis plus de `RECONCILE_GRACE_MS` (horloge du serveur). Sans tentative
 * (ligne antérieure à la migration), l'ancienneté se mesure à `updatedAt`.
 */
export function isSessionLost(task: Task, alive: readonly AliveSession[], now: number): boolean {
  if (task.status !== "in_progress") return false;
  const isAlive = alive.some(
    (session) => session.taskId === task.id && session.attemptId === task.attempt?.id,
  );
  if (isAlive) return false;
  const since = task.attempt?.claimedAt ?? task.updatedAt;
  return now - since > RECONCILE_GRACE_MS;
}
