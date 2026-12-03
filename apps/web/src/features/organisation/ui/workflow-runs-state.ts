import type { Id } from "@open-space/shared/domain";
import type { WorkflowRunView } from "../application/workflow-run-api";
import type { TaskView } from "../domain/task";

// État des exécutions de workflow connues du tableau (#75), pur. Une exécution se lit pour les tâches
// « En cours » (une par agent au plus : jamais une requête par carte) et se relit seulement quand la
// tâche a changé (agent, statut, date : chaque fin d'étape réécrit la tâche), donc au rythme de la
// relecture des tâches déjà faite par le travail en direct : aucun canal de plus.

export interface RunEntry {
  /** Ce que valait la tâche (`taskKey`) quand l'exécution a été lue. */
  readonly key: string;
  /** Nul : la tâche n'a pas de workflow (404), c'est mémorisé pour ne pas redemander. */
  readonly run: WorkflowRunView | null;
  /** Rang de la réponse (croissant) : une réponse plus ancienne que celle notée est ignorée. */
  readonly seq: number;
}

export type RunsState = Readonly<Record<Id, RunEntry>>;

type TaskLike = Pick<TaskView, "id" | "status" | "agentId" | "updatedAt">;

/** Change dès qu'une étape démarre, finit ou change d'agent : la tâche est réécrite à chaque fois. */
export const taskKey = (task: TaskLike): string =>
  `${task.status}:${task.agentId ?? ""}:${task.updatedAt}`;

/**
 * Les tâches dont l'exécution est à (re)lire : « En cours » jamais lue ou lue sous une autre clé, et « À
 * valider » dont on connaît déjà l'exécution (elle vient de s'arrêter ou de finir).
 */
export function idsToLoad(tasks: readonly TaskLike[], state: RunsState): Id[] {
  return tasks
    .filter((task) => {
      const entry = state[task.id];
      const wanted =
        task.status === "in_progress" || (task.status === "review" && entry?.run != null);
      return wanted && entry?.key !== taskKey(task);
    })
    .map((task) => task.id);
}

/** Note une réponse ; rend le même objet si une réponse plus récente (`seq`) est déjà là. */
export function recordRun(
  state: RunsState,
  taskId: Id,
  key: string,
  run: WorkflowRunView | null,
  seq: number,
): RunsState {
  const known = state[taskId];
  if (known && known.seq > seq) return state;
  return { ...state, [taskId]: { key, run, seq } };
}

/** Oublie les tâches disparues ; rend le même objet quand il n'y a rien à retirer. */
export function pruneRuns(state: RunsState, tasks: readonly Pick<TaskView, "id">[]): RunsState {
  const known = new Set(tasks.map((task) => task.id));
  const ids = Object.keys(state);
  if (ids.every((id) => known.has(id))) return state;
  return Object.fromEntries(ids.filter((id) => known.has(id)).map((id) => [id, state[id]!]));
}

/** Les exécutions connues, par tâche (sans les « pas de workflow »). */
export function activeRuns(state: RunsState): Readonly<Record<Id, WorkflowRunView>> {
  return Object.fromEntries(
    Object.entries(state).flatMap(([id, entry]) => (entry.run ? [[id, entry.run]] : [])),
  );
}
