import type { BoardActions } from "@/features/organisation/ui/task-board-actions";
import type { QuestionAnswerRequest } from "@/features/organisation/application/organisation-api";
import type { TaskChangeFailure } from "@/features/organisation/application/task-commands-from-browser";
import { err, type Result } from "@/features/organisation/domain/result";
import type { TaskView } from "@/features/organisation/domain/task";

type Outcome<T = TaskView> = Promise<Result<T, TaskChangeFailure>>;

export type { BoardActions };

/** Réponse à un agent (#260) : acceptée, elle rend la tâche répartissable, donc relance aussitôt. */
export function answeringThenDispatch(
  answer: (taskId: string, request: QuestionAnswerRequest) => Outcome,
  requestDispatch: () => void,
): (taskId: string, request: QuestionAnswerRequest) => Outcome {
  return async (taskId, request) => {
    const result = await answer(taskId, request);
    if (result.ok) requestDispatch();
    return result;
  };
}

/** Nombre d'agents au travail (#411) : une fois enregistré, les tâches en attente peuvent partir. */
export function limitThenDispatch<T, E>(
  save: (limit: number) => Promise<Result<T, E>>,
  requestDispatch: () => void,
): (limit: number) => Promise<Result<T, E>> {
  return async (limit) => {
    const result = await save(limit);
    if (result.ok) requestDispatch();
    return result;
  };
}

const UNLINKED_PAUSE =
  "L'ordinateur n'est pas relié : la session en pause ne peut pas être abandonnée. Ouvrez Open Space sur votre ordinateur, puis recommencez.";

/**
 * « Remettre à faire » une tâche en pause (#423) : l'ordinateur ne lâche sa session que sur un
 * abandon, sinon l'agent y reste occupé. Le serveur change d'abord la tâche, pour que la fin de
 * session qui suit soit ignorée.
 */
export function abandoningPause(
  actions: BoardActions,
  pausedAgent: (taskId: string) => string | null,
  computer: { readonly linked: boolean; interrupt: (agentId: string) => boolean },
): BoardActions {
  return {
    ...actions,
    changeTaskStatus: async (taskId, change) => {
      const agentId = change.action === "reset" ? pausedAgent(taskId) : null;
      if (agentId === null) return actions.changeTaskStatus(taskId, change);
      if (!computer.linked) {
        return err({ kind: "rejected", code: "computer_unlinked", message: UNLINKED_PAUSE });
      }
      const result = await actions.changeTaskStatus(taskId, change);
      if (result.ok) computer.interrupt(agentId);
      return result;
    },
  };
}

/**
 * Composition : demande une répartition au travail en direct dès qu'une tâche est prête à partir
 * (confiée à un agent ou à un groupe, créée avec un destinataire, redemandée, relancée, remise à faire), sans attendre le passage
 * périodique de 30 s. Les autres actions passent telles quelles.
 */
export function requestingDispatch(
  actions: BoardActions,
  requestDispatch: () => void,
): BoardActions {
  const then = async <T>(outcome: Outcome<T>, wanted: boolean): Outcome<T> => {
    const result = await outcome;
    if (result.ok && wanted) requestDispatch();
    return result;
  };
  return {
    ...actions,
    createTask: (request) =>
      then(
        actions.createTask(request),
        request.agentId !== undefined || request.groupId !== undefined,
      ),
    assignTask: (taskId, agentId) => then(actions.assignTask(taskId, agentId), true),
    assignTaskToGroup: (taskId, groupId) => then(actions.assignTaskToGroup(taskId, groupId), true),
    changeTaskStatus: (taskId, change) =>
      then(actions.changeTaskStatus(taskId, change), change.action !== "approve"),
  };
}
