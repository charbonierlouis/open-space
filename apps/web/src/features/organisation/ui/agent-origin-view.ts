import type { Id, TaskStatus } from "@open-space/shared/domain";
import type { Agent } from "../domain/agent";
import type { TaskView } from "../domain/task";
import type { Workflow } from "../domain/workflow";
import type { WorkflowRunView } from "../application/workflow-run-api";

/**
 * Modèle de vue des tâches créées par un agent (#212) : fonctions pures. Le texte des tâches vient du
 * modèle : il est affiché en texte brut (React l'échappe).
 */

const STATUS_LABELS: Record<TaskStatus, string> = {
  backlog: "Boîte à idées",
  todo: "À faire",
  in_progress: "En cours",
  review: "À valider",
  done: "Terminé",
};

/** Agent introuvable (renvoyé, supprimé) : libellé neutre. */
const NEUTRAL_AGENT = "un agent";

const creatorName = (task: TaskView, agents: readonly Agent[]): string =>
  agents.find((agent) => agent.id === task.createdByAgent?.agentId)?.name ?? NEUTRAL_AGENT;

/** Badge de la carte : « Créée par Ada » ; `null` pour une tâche qui n'a pas été créée par un agent. */
export function createdByLabel(task: TaskView, agents: readonly Agent[]): string | null {
  return task.createdByAgent ? `Créée par ${creatorName(task, agents)}` : null;
}

export interface TaskOriginView {
  readonly text: string;
  /** La tâche source, si elle est au tableau (lien) ; `null` : supprimée ou archivée. */
  readonly source: { readonly id: Id; readonly status: TaskStatus } | null;
}

/** Origine pour le détail : « Créée par Ada depuis « Préparer la sortie » » ou « … une tâche qui n'est plus au tableau ». */
export function taskOriginView(
  task: TaskView,
  tasks: readonly TaskView[],
  agents: readonly Agent[],
): TaskOriginView | null {
  if (!task.createdByAgent) return null;
  const who = creatorName(task, agents);
  const source = tasks.find((candidate) => candidate.id === task.createdByAgent?.sourceTaskId);
  return source
    ? {
        text: `Créée par ${who} depuis « ${source.title} »`,
        source: { id: source.id, status: source.status },
      }
    : { text: `Créée par ${who} depuis une tâche qui n'est plus au tableau`, source: null };
}

export interface CreatedTaskItem {
  readonly id: Id;
  readonly title: string;
  readonly statusLabel: string;
}

const toItem = (other: TaskView): CreatedTaskItem => ({
  id: other.id,
  title: other.title,
  statusLabel: STATUS_LABELS[other.status],
});

/** Index des tâches créées par un agent, par tâche source, de la plus ancienne à la plus récente : une seule passe. */
export function indexCreatedTasks(tasks: readonly TaskView[]): Map<Id, CreatedTaskItem[]> {
  const grouped = new Map<Id, TaskView[]>();
  for (const task of tasks) {
    const source = task.createdByAgent?.sourceTaskId;
    if (source === undefined) continue;
    const list = grouped.get(source);
    if (list) list.push(task);
    else grouped.set(source, [task]);
  }
  return new Map(
    [...grouped].map(([source, list]) => [
      source,
      list.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id)).map(toItem),
    ]),
  );
}

/** Les tâches créées depuis cette tâche source, lues dans l'index. */
export function createdTasksFrom(
  index: ReadonlyMap<Id, CreatedTaskItem[]>,
  task: TaskView,
): CreatedTaskItem[] {
  return index.get(task.id) ?? [];
}

/** Les tâches chargées créées depuis cette tâche source, de la plus ancienne à la plus récente. */
export function createdTasksView(task: TaskView, tasks: readonly TaskView[]): CreatedTaskItem[] {
  return createdTasksFrom(indexCreatedTasks(tasks), task);
}

const agentName = (agentId: Id | undefined, agents: readonly Agent[]): string =>
  agents.find((agent) => agent.id === agentId)?.name ?? NEUTRAL_AGENT;

export interface WorkflowOrigin {
  /** « Créé par Ada ». */
  readonly badge: string;
  /** « depuis « Préparer la sortie » » ou « depuis une tâche qui n'est plus au tableau ». */
  readonly detail: string;
}

/** Origine d'un workflow créé par un agent (#213) ; `null` : créé par l'utilisateur, copié ou par défaut. */
export function workflowOriginView(
  workflow: Pick<Workflow, "createdByAgent">,
  tasks: readonly TaskView[],
  agents: readonly Agent[],
): WorkflowOrigin | null {
  const by = workflow.createdByAgent;
  if (!by) return null;
  const source = tasks.find((task) => task.id === by.sourceTaskId);
  return {
    badge: `Créé par ${agentName(by.agentId, agents)}`,
    detail: source ? `depuis « ${source.title} »` : "depuis une tâche qui n'est plus au tableau",
  };
}

/** « Workflow lancé par Ada » pour une exécution lancée par un agent (#213) ; `null` sinon. */
export function runStartedByLabel(
  run: Pick<WorkflowRunView, "startedByAgent"> | undefined,
  agents: readonly Agent[],
): string | null {
  const by = run?.startedByAgent;
  return by ? `Workflow lancé par ${agentName(by.agentId, agents)}` : null;
}
