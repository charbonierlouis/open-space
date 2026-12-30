import type { Id } from "@open-space/shared/domain";
import type { CompanyApiFailure } from "../application/company-api";
import type {
  RoutineApi,
  RoutineChanges,
  RoutineListing,
  RoutineRequest,
  RoutineRun,
} from "../application/routine-api";
import { err, ok, type Result } from "../domain/result";
import {
  MISSED_POLICIES,
  ROUTINE_SKIP_REASONS,
  type RoutineAssignee,
  type RoutineBlocked,
  type RoutineLastResult,
  type RoutineLastResultKind,
} from "../domain/routine";
import type { RoutineSchedule, TimeOfDay } from "../domain/routine-schedule";
import type { TaskView } from "../domain/task";
import type { WorkflowProgress, WorkflowProgressStatus } from "../domain/workflow-run";
import type { FetchLike } from "./http-company-api";
import { toTask } from "./http-organisation-api";
import { isObject, isString, JSON_HEADERS, sendJson, UNAVAILABLE, type Json } from "./http-json";

const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const LAST_RESULT_KINDS: readonly RoutineLastResultKind[] = [
  "validated",
  "to_validate",
  "running",
  "waiting_answer",
  "paused",
  "failed",
  "skipped_computer_off",
  "skipped_previous_running",
  "skipped_previous_paused",
  "skipped_previous_question",
  "skipped_assignee_unavailable",
];

const PROGRESS_STATUSES: readonly WorkflowProgressStatus[] = [
  "running",
  "paused",
  "done",
  "stopped",
];

/** Le champ d'avancement s'il est lisible, sinon rien (absent, ou état inconnu d'un serveur plus récent). */
function progressField(raw: unknown): { workflowProgress?: WorkflowProgress } {
  if (!isObject(raw) || !isNumber(raw.stepIndex) || !isNumber(raw.stepCount)) return {};
  const status = PROGRESS_STATUSES.find((candidate) => candidate === raw.status);
  if (!status || !isString(raw.stepTitle)) return {};
  const { stepIndex, stepCount, stepTitle } = raw;
  return { workflowProgress: { stepIndex, stepCount, stepTitle, status } };
}

function toTime(raw: unknown): TimeOfDay | null {
  if (!isObject(raw) || !isNumber(raw.hour) || !isNumber(raw.minute)) return null;
  return { hour: raw.hour, minute: raw.minute };
}

function toSchedule(raw: unknown): RoutineSchedule | null {
  if (!isObject(raw)) return null;
  switch (raw.kind) {
    case "once":
      return isNumber(raw.at) ? { kind: "once", at: raw.at } : null;
    case "cron":
      return isString(raw.expression) ? { kind: "cron", expression: raw.expression } : null;
    case "daily": {
      const time = toTime(raw.time);
      return time ? { kind: "daily", time } : null;
    }
    case "weekly": {
      const time = toTime(raw.time);
      const days = Array.isArray(raw.days) ? raw.days : null;
      return time && days && days.every(isNumber) ? { kind: "weekly", days, time } : null;
    }
    case "monthly": {
      const time = toTime(raw.time);
      return time && isNumber(raw.dayOfMonth)
        ? { kind: "monthly", dayOfMonth: raw.dayOfMonth, time }
        : null;
    }
    default:
      return null;
  }
}

function toAssignee(raw: unknown): RoutineAssignee | null {
  if (!isObject(raw)) return null;
  if (raw.kind === "ceo") return { kind: "ceo" };
  if (raw.kind === "agent" && isString(raw.agentId)) return { kind: "agent", agentId: raw.agentId };
  if (raw.kind === "workflow" && isString(raw.workflowId)) {
    return { kind: "workflow", workflowId: raw.workflowId };
  }
  return null;
}

/** Dernier résultat ; `undefined` si la forme est invalide, `null` s'il n'y en a pas. */
function toLastResult(raw: unknown): RoutineLastResult | null | undefined {
  if (raw === null) return null;
  if (!isObject(raw) || !isNumber(raw.dueAt)) return undefined;
  // Un résultat d'un genre inconnu (serveur plus récent) ne fait pas échouer la liste : on l'ignore.
  const kind = LAST_RESULT_KINDS.find((candidate) => candidate === raw.kind);
  return kind ? { kind, dueAt: raw.dueAt, ...progressField(raw.workflowProgress) } : null;
}

/** Routine bloquée ; `null` si absente ou de forme inconnue (serveur plus ancien ou plus récent). */
function toBlocked(raw: unknown): RoutineBlocked | null {
  if (!isObject(raw) || !isString(raw.stepName) || !isString(raw.runId) || !isString(raw.taskId)) {
    return null;
  }
  if (raw.pauseMessage !== null && !isString(raw.pauseMessage)) return null;
  return {
    stepName: raw.stepName,
    pauseMessage: raw.pauseMessage,
    runId: raw.runId,
    taskId: raw.taskId,
  };
}

function toListing(raw: unknown): RoutineListing | null {
  if (!isObject(raw)) return null;
  const { id, title, description, officeId, timeZone, summary } = raw;
  if (![id, title, description, officeId, timeZone, summary].every(isString)) return null;
  const schedule = toSchedule(raw.schedule);
  const assignee = toAssignee(raw.assignee);
  const lastResult = toLastResult(raw.lastResult);
  if (!schedule || !assignee || lastResult === undefined) return null;
  if (!MISSED_POLICIES.some((policy) => policy === raw.missedPolicy)) return null;
  if (raw.status !== "active" && raw.status !== "paused") return null;
  if (raw.endsAt !== null && !isNumber(raw.endsAt)) return null;
  if (raw.nextDueAt !== null && !isNumber(raw.nextDueAt)) return null;
  if (raw.approximateTime !== null && !isString(raw.approximateTime)) return null;
  if (!Array.isArray(raw.nextRuns) || !raw.nextRuns.every(isNumber)) return null;
  if (!isNumber(raw.runsPerWeek) || typeof raw.costly !== "boolean") return null;
  if (![raw.startsAt, raw.createdAt, raw.updatedAt].every(isNumber)) return null;
  return {
    id: id as string,
    title: title as string,
    description: description as string,
    officeId: officeId as string,
    assignee,
    schedule,
    timeZone: timeZone as string,
    startsAt: raw.startsAt as number,
    endsAt: raw.endsAt,
    missedPolicy: raw.missedPolicy as RoutineListing["missedPolicy"],
    status: raw.status,
    nextDueAt: raw.nextDueAt,
    createdAt: raw.createdAt as number,
    updatedAt: raw.updatedAt as number,
    summary: summary as string,
    approximateTime: raw.approximateTime,
    nextRuns: raw.nextRuns,
    lastResult,
    blocked: toBlocked(raw.blocked),
    runsPerWeek: raw.runsPerWeek,
    costly: raw.costly,
  };
}

function toRun(raw: unknown): RoutineRun | null {
  if (!isObject(raw) || !isNumber(raw.dueAt)) return null;
  if (raw.kind === "task") {
    const task = toTask(raw.task);
    return task
      ? { kind: "task", dueAt: raw.dueAt, task, ...progressField(raw.workflowProgress) }
      : null;
  }
  // Un motif inconnu (serveur plus récent) s'affiche comme « précédente pas finie », sans casser l'historique.
  const reason =
    ROUTINE_SKIP_REASONS.find((candidate) => candidate === raw.reason) ?? "previous_running";
  if (raw.kind === "skipped" && isNumber(raw.missedCount)) {
    return { kind: "skipped", dueAt: raw.dueAt, reason, missedCount: raw.missedCount };
  }
  return null;
}

/** Adapter du port `RoutineApi` par `fetch` (même origine). */
export class HttpRoutineApi implements RoutineApi {
  constructor(private readonly fetchFn: FetchLike) {}

  async list(): Promise<Result<RoutineListing[], CompanyApiFailure>> {
    const body = await this.call("/api/routines", { cache: "no-store" });
    if (!body.ok) return body;
    if (!isObject(body.value) || !Array.isArray(body.value.routines)) return err(UNAVAILABLE);
    const routines = body.value.routines.map(toListing);
    return routines.some((routine) => routine === null)
      ? err(UNAVAILABLE)
      : ok(routines as RoutineListing[]);
  }

  create(request: RoutineRequest): Promise<Result<RoutineListing, CompanyApiFailure>> {
    return this.oneRoutine("/api/routines", this.write("POST", request));
  }

  update(id: Id, changes: RoutineChanges): Promise<Result<RoutineListing, CompanyApiFailure>> {
    return this.oneRoutine(`/api/routines/${encodeURIComponent(id)}`, this.write("PATCH", changes));
  }

  async remove(id: Id): Promise<Result<void, CompanyApiFailure>> {
    const reply = await sendJson(this.fetchFn, `/api/routines/${encodeURIComponent(id)}`, {
      method: "DELETE",
      cache: "no-store",
    });
    return reply.ok ? ok(undefined) : reply;
  }

  async runNow(id: Id): Promise<Result<TaskView, CompanyApiFailure>> {
    const body = await this.call(
      `/api/routines/${encodeURIComponent(id)}/run`,
      this.write("POST", {}),
    );
    if (!body.ok) return body;
    const task = isObject(body.value) ? toTask(body.value.task) : null;
    return task ? ok(task) : err(UNAVAILABLE);
  }

  async history(id: Id, limit: number): Promise<Result<RoutineRun[], CompanyApiFailure>> {
    const body = await this.call(`/api/routines/${encodeURIComponent(id)}/history?limit=${limit}`, {
      cache: "no-store",
    });
    if (!body.ok) return body;
    if (!isObject(body.value) || !Array.isArray(body.value.entries)) return err(UNAVAILABLE);
    const entries = body.value.entries.map(toRun);
    return entries.some((entry) => entry === null) ? err(UNAVAILABLE) : ok(entries as RoutineRun[]);
  }

  private write(method: string, body: Json | RoutineRequest | RoutineChanges): RequestInit {
    return { method, cache: "no-store", headers: JSON_HEADERS, body: JSON.stringify(body) };
  }

  private async oneRoutine(
    url: string,
    init: RequestInit,
  ): Promise<Result<RoutineListing, CompanyApiFailure>> {
    const body = await this.call(url, init);
    if (!body.ok) return body;
    const routine = isObject(body.value) ? toListing(body.value.routine) : null;
    return routine ? ok(routine) : err(UNAVAILABLE);
  }

  /** Corps JSON d'un succès (illisible : indisponible), sinon l'échec. */
  private async call(url: string, init: RequestInit): Promise<Result<unknown, CompanyApiFailure>> {
    const reply = await sendJson(this.fetchFn, url, init);
    if (!reply.ok) return reply;
    return reply.value.body === null ? err(UNAVAILABLE) : ok(reply.value.body);
  }
}
