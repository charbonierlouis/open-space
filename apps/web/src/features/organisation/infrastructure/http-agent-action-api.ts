import {
  isAgentActionRefusalCode,
  type AgentActionOutcome,
  type AgentActionResult,
  type AgentCreatedTaskStatus,
  type AgentWorkflowRunStarted,
} from "@open-space/shared/domain";
import type { AgentActionApi, AgentActionRequest } from "../application/agent-action-link";
import type { CompanyApiFailure } from "../application/company-api";
import { err, ok, type Result } from "../domain/result";
import type { FetchLike } from "./http-company-api";
import { isObject, isString, JSON_HEADERS, sendJson, UNAVAILABLE } from "./http-json";

const CREATED_STATUSES: readonly string[] = ["todo", "backlog"] satisfies AgentCreatedTaskStatus[];

/** Exécution lancée (DTO non fiable), recopiée champ par champ ; `null` si hors forme. */
function toRunStarted(raw: unknown): AgentWorkflowRunStarted | null {
  if (!isObject(raw)) return null;
  const { runId, workflowId, agentId } = raw;
  if (!isString(runId) || !isString(workflowId) || !isString(agentId)) return null;
  return { runId, workflowId, agentId };
}

/** Résultat d'une action réussie (DTO non fiable) → résultat du domaine, forme exacte ; `null` si illisible. */
function toResult(raw: Record<string, unknown>): AgentActionResult | null {
  if (raw.kind === "create_workflow") {
    return isString(raw.workflowId)
      ? { kind: "create_workflow", workflowId: raw.workflowId }
      : null;
  }
  if (raw.kind === "start_workflow") {
    const run = toRunStarted(raw);
    return run && isString(raw.taskId)
      ? { kind: "start_workflow", taskId: raw.taskId, ...run }
      : null;
  }
  const { kind, taskId, taskStatus, officeId } = raw;
  if (kind !== "create_task" || !isString(taskId) || !isString(officeId)) return null;
  if (raw.workflowRun !== undefined) {
    // Tâche lancée dans un workflow : « En cours » chez l'agent de la première étape.
    const workflowRun = toRunStarted(raw.workflowRun);
    if (taskStatus !== "in_progress" || !workflowRun) return null;
    return { kind, taskId, taskStatus, officeId, workflowRun };
  }
  if (!isString(taskStatus) || !CREATED_STATUSES.includes(taskStatus)) return null;
  return { kind, taskId, taskStatus: taskStatus as AgentCreatedTaskStatus, officeId };
}

/** Issue du serveur (DTO non fiable) → issue du domaine, forme exacte ; `null` si illisible. */
function toOutcome(raw: unknown): AgentActionOutcome | null {
  if (!isObject(raw)) return null;
  if (raw.status === "refused") {
    return isAgentActionRefusalCode(raw.code) && isString(raw.message)
      ? { status: "refused", code: raw.code, message: raw.message }
      : null;
  }
  if (raw.status !== "done" || !isObject(raw.result)) return null;
  const result = toResult(raw.result);
  return result ? { status: "done", result } : null;
}

/**
 * Client HTTP des actions d'organisation d'un agent : `POST /api/tasks/from-agent` (#212 : tâche ;
 * #213 : création et lancement d'un workflow). Le serveur renvoie toujours une issue (200).
 */
export class HttpAgentActionApi implements AgentActionApi {
  constructor(private readonly fetchFn: FetchLike) {}

  async perform(
    request: AgentActionRequest,
  ): Promise<Result<AgentActionOutcome, CompanyApiFailure>> {
    const sent = await sendJson(this.fetchFn, "/api/tasks/from-agent", {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify(request),
    });
    if (!sent.ok) return sent;
    const outcome = toOutcome(sent.value.body);
    return outcome ? ok(outcome) : err(UNAVAILABLE);
  }
}
