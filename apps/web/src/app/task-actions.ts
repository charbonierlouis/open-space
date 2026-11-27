import type { BoardActions } from "@/features/organisation/ui/task-board-actions";
import type { TaskChangeFailure } from "@/features/organisation/application/task-commands-from-browser";
import type { Result } from "@/features/organisation/domain/result";
import type { TaskView } from "@/features/organisation/domain/task";

type Outcome<T = TaskView> = Promise<Result<T, TaskChangeFailure>>;

export type { BoardActions };

/**
 * Composition : demande une répartition au travail en direct dès qu'une tâche est prête à partir
 * (confiée, créée avec un agent, redemandée, relancée, remise à faire), sans attendre le passage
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
    createTask: (request) => then(actions.createTask(request), request.agentId !== undefined),
    assignTask: (taskId, agentId) => then(actions.assignTask(taskId, agentId), true),
    changeTaskStatus: (taskId, change) =>
      then(actions.changeTaskStatus(taskId, change), change.action !== "approve"),
  };
}
