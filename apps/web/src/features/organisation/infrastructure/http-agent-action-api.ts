import {
  isAgentActionRefusalCode,
  type AgentActionOutcome,
  type AgentCreatedTaskStatus,
} from "@open-space/shared/domain";
import type { AgentActionApi, AgentActionRequest } from "../application/agent-action-link";
import type { CompanyApiFailure } from "../application/company-api";
import { err, ok, type Result } from "../domain/result";
import type { FetchLike } from "./http-company-api";
import { isObject, isString, JSON_HEADERS, sendJson, UNAVAILABLE } from "./http-json";

const CREATED_STATUSES: readonly string[] = ["todo", "backlog"] satisfies AgentCreatedTaskStatus[];

/** Issue du serveur (DTO non fiable) → issue du domaine, forme exacte ; `null` si illisible. */
function toOutcome(raw: unknown): AgentActionOutcome | null {
  if (!isObject(raw)) return null;
  if (raw.status === "refused") {
    return isAgentActionRefusalCode(raw.code) && isString(raw.message)
      ? { status: "refused", code: raw.code, message: raw.message }
      : null;
  }
  if (raw.status !== "done" || !isObject(raw.result)) return null;
  const { kind, taskId, taskStatus, officeId } = raw.result;
  if (kind !== "create_task" || !isString(taskId) || !isString(officeId)) return null;
  if (!isString(taskStatus) || !CREATED_STATUSES.includes(taskStatus)) return null;
  return {
    status: "done",
    result: { kind, taskId, taskStatus: taskStatus as AgentCreatedTaskStatus, officeId },
  };
}

/** Client HTTP de la création d'une tâche par un agent : `POST /api/tasks/from-agent` (#212). */
export class HttpAgentActionApi implements AgentActionApi {
  constructor(private readonly fetchFn: FetchLike) {}

  async createTask(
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
