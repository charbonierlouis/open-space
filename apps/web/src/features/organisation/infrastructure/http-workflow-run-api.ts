import type { Id, StepVerdict } from "@open-space/shared/domain";
import type { CompanyApiFailure } from "../application/company-api";
import type {
  RunHistoryEntry,
  WorkflowRunApi,
  WorkflowRunView,
} from "../application/workflow-run-api";
import { err, ok, type Result } from "../domain/result";
import type { WorkflowStep } from "../domain/workflow";
import type { StepIssue, StopReason, WorkflowRunStatus } from "../domain/workflow-run";
import type { FetchLike } from "./http-company-api";
import { isObject, isString, JSON_HEADERS, sendJson, UNAVAILABLE } from "./http-json";
import { toStep } from "./http-workflow-api";

const STATUSES: readonly WorkflowRunStatus[] = ["running", "paused", "completed", "stopped"];
const ISSUES: readonly StepIssue[] = ["running", "ok", "ko", "failed"];
const STOP_REASONS: readonly StopReason[] = ["too_many_loops", "user"];

const isNumber = (value: unknown): value is number => typeof value === "number";
const nullableString = (value: unknown): value is string | null =>
  value === null || isString(value);

function toVerdict(raw: unknown): StepVerdict | null | undefined {
  if (raw === null) return null;
  if (!isObject(raw) || !isString(raw.comment) || typeof raw.missing !== "boolean") {
    return undefined;
  }
  if (raw.outcome === "ok" && !raw.missing)
    return { outcome: "ok", comment: raw.comment, missing: false };
  if (raw.outcome === "ko") return { outcome: "ko", comment: raw.comment, missing: raw.missing };
  return undefined;
}

function toRecord(raw: unknown): RunHistoryEntry | null {
  if (!isObject(raw)) return null;
  const { stepId, agentId, attemptId, startedAt, finishedAt, issue, result, failure } = raw;
  const verdict = toVerdict(raw.verdict);
  if (![stepId, agentId, attemptId].every(isString) || !isNumber(startedAt)) return null;
  if (!(finishedAt === null || isNumber(finishedAt))) return null;
  if (!ISSUES.includes(issue as StepIssue)) return null;
  if (
    !nullableString(result) ||
    !nullableString(failure) ||
    typeof raw.resultTruncated !== "boolean"
  ) {
    return null;
  }
  if (verdict === undefined) return null;
  return {
    stepId: stepId as string,
    agentId: agentId as string,
    attemptId: attemptId as string,
    startedAt,
    finishedAt,
    issue: issue as StepIssue,
    result,
    resultTruncated: raw.resultTruncated,
    verdict,
    failure,
    ...(raw.invalidCommand === true && { invalidCommand: true as const }),
  };
}

/** Trace de l'agent qui a lancé l'exécution (#213) : absente (serveur plus ancien) = aucune ; mal formée = `null`. */
function toStartedByAgent(raw: unknown): { value: WorkflowRunView["startedByAgent"] } | null {
  if (raw === undefined || raw === null) return { value: null };
  if (!isObject(raw)) return null;
  const { agentId, sourceTaskId, requestId } = raw;
  if (![agentId, sourceTaskId, requestId].every(isString)) return null;
  return {
    value: {
      agentId: agentId as string,
      sourceTaskId: sourceTaskId as string,
      requestId: requestId as string,
    },
  };
}

function toRun(raw: unknown): WorkflowRunView | null {
  if (!isObject(raw) || !Array.isArray(raw.steps) || !Array.isArray(raw.history)) return null;
  const { id, taskId, workflowId, currentStepId, status, stopReason } = raw;
  // Absent : serveur plus ancien (déploiement en cours), l'étape est tenue pour démarrée.
  const launched = raw.launched ?? true;
  if (typeof launched !== "boolean") return null;
  if (![id, taskId, workflowId, currentStepId].every(isString)) return null;
  if (!STATUSES.includes(status as WorkflowRunStatus)) return null;
  if (!(stopReason === null || STOP_REASONS.includes(stopReason as StopReason))) return null;
  if (!nullableString(raw.stopMessage) || !nullableString(raw.pauseMessage)) return null;
  if (typeof raw.awaitingDispatch !== "boolean" || typeof raw.current !== "boolean") return null;
  if (![raw.loops, raw.maxLoops, raw.createdAt, raw.updatedAt].every(isNumber)) return null;
  const steps = raw.steps.map(toStep);
  const history = raw.history.map(toRecord);
  if (steps.includes(null) || history.includes(null)) return null;
  const startedByAgent = toStartedByAgent(raw.startedByAgent);
  if (startedByAgent === null) return null;
  return {
    id: id as string,
    taskId: taskId as string,
    workflowId: workflowId as string,
    currentStepId: currentStepId as string,
    status: status as WorkflowRunStatus,
    stopReason: stopReason as StopReason | null,
    stopMessage: raw.stopMessage,
    pauseMessage: raw.pauseMessage,
    awaitingDispatch: raw.awaitingDispatch,
    launched,
    current: raw.current,
    loops: raw.loops as number,
    maxLoops: raw.maxLoops as number,
    steps: steps as WorkflowStep[],
    history: history as RunHistoryEntry[],
    startedByAgent: startedByAgent.value,
    createdAt: raw.createdAt as number,
    updatedAt: raw.updatedAt as number,
  };
}

/** Adapter du port `WorkflowRunApi` par `fetch` (même origine). */
export class HttpWorkflowRunApi implements WorkflowRunApi {
  constructor(private readonly fetchFn: FetchLike) {}

  launch(taskId: Id, workflowId: string): Promise<Result<WorkflowRunView, CompanyApiFailure>> {
    return this.run(this.url(taskId), this.write({ workflowId }));
  }

  async get(taskId: Id): Promise<Result<WorkflowRunView | null, CompanyApiFailure>> {
    const reply = await sendJson(this.fetchFn, this.url(taskId), { cache: "no-store" });
    // 404 : pas d'exécution pour cette tâche (ce n'est pas une erreur du point de vue de l'écran).
    if (!reply.ok) {
      return reply.error.kind === "rejected" && reply.error.code === "not_found" ? ok(null) : reply;
    }
    return this.parse(reply.value.body);
  }

  retry(taskId: Id): Promise<Result<WorkflowRunView, CompanyApiFailure>> {
    return this.run(`${this.url(taskId)}/retry`, this.write({}));
  }

  stop(taskId: Id): Promise<Result<WorkflowRunView, CompanyApiFailure>> {
    return this.run(`${this.url(taskId)}/stop`, this.write({}));
  }

  private url = (taskId: Id) => `/api/tasks/${encodeURIComponent(taskId)}/workflow`;

  private write = (body: unknown): RequestInit => ({
    method: "POST",
    cache: "no-store",
    headers: JSON_HEADERS,
    body: JSON.stringify(body),
  });

  private async run(
    url: string,
    init: RequestInit,
  ): Promise<Result<WorkflowRunView, CompanyApiFailure>> {
    const reply = await sendJson(this.fetchFn, url, init);
    if (!reply.ok) return reply;
    const parsed = this.parse(reply.value.body);
    if (!parsed.ok) return parsed;
    return parsed.value ? ok(parsed.value) : err(UNAVAILABLE);
  }

  private parse(body: unknown): Result<WorkflowRunView | null, CompanyApiFailure> {
    const run = isObject(body) ? toRun(body.run) : null;
    return run ? ok(run) : err(UNAVAILABLE);
  }
}
