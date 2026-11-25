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

export type TaskFailure =
  | { readonly kind: "failed"; readonly reason: TaskFailureReason; readonly message: string }
  | { readonly kind: "rejected"; readonly reason: TaskRejectionReason; readonly message: string };

export type Task = Readonly<SharedTask> &
  Timestamps & {
    readonly resultTruncated: boolean;
    readonly failure: TaskFailure | null;
    /** Consommation de la dernière session terminée. */
    readonly usage: TaskUsage | null;
  };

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

const isRunningFor = (task: Task, agentId: Id): boolean =>
  task.status === "in_progress" && task.agentId === agentId;

/**
 * `task.started` : todo → in_progress (efface les traces de l'exécution précédente). L'agent doit
 * être celui de la tâche ET toujours dans son bureau : sinon la session s'ouvrirait dans le
 * dossier d'un autre bureau.
 */
export function startTask(
  task: Task,
  agent: AgentRef | null,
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
    updatedAt: now,
  });
}

/** `task.completed` : in_progress → review. */
export function completeTask(
  task: Task,
  input: { agentId: Id; result: string; resultTruncated: boolean; usage: TaskUsage },
  now: number,
): Result<Task, OrganisationError> {
  const usage = validateUsage(input.usage);
  if (!usage.ok) return usage;
  if (!isRunningFor(task, input.agentId)) return forbidden("terminer");
  return ok({
    ...task,
    status: "review",
    result: truncate(input.result),
    resultTruncated: input.resultTruncated || input.result.length > MAX_TASK_RESULT_LENGTH,
    usage: usage.value,
    updatedAt: now,
  });
}

/** `task.failed` : in_progress → todo, l'échec est conservé. */
export function failTask(
  task: Task,
  input: { agentId: Id; reason: TaskFailureReason; message: string; usage: TaskUsage | null },
  now: number,
): Result<Task, OrganisationError> {
  const usage = validateUsage(input.usage);
  if (!usage.ok) return usage;
  if (!isRunningFor(task, input.agentId)) return forbidden("échouer");
  return ok({
    ...task,
    status: "todo",
    failure: { kind: "failed", reason: input.reason, message: truncate(input.message) },
    usage: usage.value,
    updatedAt: now,
  });
}

/**
 * `task.rejected` : todo → todo. Un second refus de même contenu est **accepté** : sans identifiant
 * de tentative dans le protocole, il ne se distingue pas d'une nouvelle tentative légitime (relance
 * refusée pour la même raison). Limite connue : le doublon de relais multi-onglets d'un même refus
 * est donc journalisé deux fois (voir docs/architecture.md).
 */
export function rejectTask(
  task: Task,
  input: { agentId: Id; reason: TaskRejectionReason; message: string },
  now: number,
): Result<Task, OrganisationError> {
  const failure: TaskFailure = {
    kind: "rejected",
    reason: input.reason,
    message: truncate(input.message),
  };
  if (task.status !== "todo" || task.agentId !== input.agentId) return forbidden("refuser");
  return ok({ ...task, failure, updatedAt: now });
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
    ? ok({ ...task, status: "todo", updatedAt: now })
    : forbidden("remettre à faire");
}
