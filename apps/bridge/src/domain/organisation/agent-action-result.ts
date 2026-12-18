import type { AgentAction, AgentActionResult } from "@open-space/shared/domain";

/**
 * Le résultat rendu par un onglet répond-il bien à la demande ? Sorte identique ; pour `create_task`,
 * `workflowRun` présent si et seulement si la demande portait `workflowId` (même workflow, tâche
 * « En cours ») ; pour `start_workflow`, `taskId` et `workflowId` égaux à ceux de la demande.
 */
export function isResultForAction(action: AgentAction, result: AgentActionResult): boolean {
  if (result.kind !== action.kind) return false;
  if (action.kind === "create_task" && result.kind === "create_task") {
    if (action.workflowId === undefined) {
      return result.workflowRun === undefined && (result.taskStatus as string) !== "in_progress";
    }
    return (
      result.workflowRun !== undefined &&
      result.workflowRun.workflowId === action.workflowId &&
      result.taskStatus === "in_progress"
    );
  }
  if (action.kind === "start_workflow" && result.kind === "start_workflow") {
    return result.taskId === action.taskId && result.workflowId === action.workflowId;
  }
  return true;
}
