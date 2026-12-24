import type { Id } from "@open-space/shared/domain";
import type { CompanyApiFailure } from "../application/company-api";
import type { WorkflowApi } from "../application/workflow-api";
import { err, ok, type Result } from "../domain/result";
import type { Continuation, Workflow, WorkflowDraft, WorkflowStep } from "../domain/workflow";
import type { FetchLike } from "./http-company-api";
import { isObject, isString, JSON_HEADERS, sendJson, UNAVAILABLE } from "./http-json";

function toContinuation(raw: unknown): Continuation | null {
  if (!isObject(raw)) return null;
  if (raw.kind === "end") return { kind: "end" };
  if (raw.kind === "step" && isString(raw.stepId)) return { kind: "step", stepId: raw.stepId };
  return null;
}

export function toStep(raw: unknown): WorkflowStep | null {
  if (!isObject(raw)) return null;
  const { id, title, instructions, agentId, groupId } = raw;
  if (![id, title, instructions].every(isString)) return null;
  // L'agent est nul pour un workflow par défaut (générique) ou une étape à réparer ; le champ est obligatoire.
  if (agentId !== null && !isString(agentId)) return null;
  // Étape confiée à un groupe (#417) : le champ est absent des étapes d'agent.
  if (groupId !== undefined && groupId !== null && !isString(groupId)) return null;
  const base = {
    id,
    title,
    instructions,
    agentId,
    ...(isString(groupId) && { groupId }),
  } as {
    id: string;
    title: string;
    instructions: string;
    agentId: string | null;
    groupId?: string;
  };
  if (raw.type === "work") {
    const next = toContinuation(raw.next);
    return next ? { ...base, type: "work", next } : null;
  }
  if (raw.type === "check") {
    const onOk = toContinuation(raw.onOk);
    const onKo = toContinuation(raw.onKo);
    return onOk && onKo ? { ...base, type: "check", onOk, onKo } : null;
  }
  return null;
}

/** Trace de l'agent créateur (#213) : absente (serveur plus ancien) = aucune ; mal formée = `null`. */
function toCreatedByAgent(raw: unknown): { value: Workflow["createdByAgent"] } | null {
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

function toWorkflow(raw: unknown): Workflow | null {
  if (!isObject(raw) || !Array.isArray(raw.steps)) return null;
  const { id, name, description, startStepId, maxLoops, createdAt, updatedAt } = raw;
  if (![id, name, description, startStepId].every(isString)) return null;
  if (![maxLoops, createdAt, updatedAt].every((value) => typeof value === "number")) return null;
  if (raw.origin !== "builtin" && raw.origin !== "custom") return null;
  const steps = raw.steps.map(toStep);
  if (steps.some((step) => step === null)) return null;
  const createdByAgent = toCreatedByAgent(raw.createdByAgent);
  if (createdByAgent === null) return null;
  return {
    id,
    origin: raw.origin,
    name,
    description,
    startStepId,
    maxLoops,
    steps,
    createdByAgent: createdByAgent.value,
    createdAt,
    updatedAt,
  } as Workflow;
}

/** Adapter du port `WorkflowApi` par `fetch` (même origine). */
export class HttpWorkflowApi implements WorkflowApi {
  constructor(private readonly fetchFn: FetchLike) {}

  async list(): Promise<Result<Workflow[], CompanyApiFailure>> {
    const body = await this.call("/api/workflows", { cache: "no-store" });
    if (!body.ok) return body;
    if (!isObject(body.value) || !Array.isArray(body.value.workflows)) return err(UNAVAILABLE);
    const workflows = body.value.workflows.map(toWorkflow);
    if (workflows.some((workflow) => workflow === null)) return err(UNAVAILABLE);
    return ok(workflows as Workflow[]);
  }

  async get(id: Id): Promise<Result<Workflow, CompanyApiFailure>> {
    return this.oneWorkflow(`/api/workflows/${encodeURIComponent(id)}`, { cache: "no-store" });
  }

  async create(draft: WorkflowDraft): Promise<Result<Workflow, CompanyApiFailure>> {
    return this.oneWorkflow("/api/workflows", this.write("POST", draft));
  }

  async update(
    id: Id,
    changes: Partial<WorkflowDraft>,
  ): Promise<Result<Workflow, CompanyApiFailure>> {
    return this.oneWorkflow(
      `/api/workflows/${encodeURIComponent(id)}`,
      this.write("PATCH", changes),
    );
  }

  async remove(id: Id): Promise<Result<void, CompanyApiFailure>> {
    const reply = await this.send(`/api/workflows/${encodeURIComponent(id)}`, {
      method: "DELETE",
      cache: "no-store",
    });
    if (!reply.ok) return reply;
    return ok(undefined);
  }

  async duplicate(id: Id, name?: string): Promise<Result<Workflow, CompanyApiFailure>> {
    return this.oneWorkflow(
      `/api/workflows/${encodeURIComponent(id)}/duplicate`,
      this.write("POST", name === undefined ? {} : { name }),
    );
  }

  private write(method: string, body: unknown): RequestInit {
    return { method, cache: "no-store", headers: JSON_HEADERS, body: JSON.stringify(body) };
  }

  private async oneWorkflow(
    url: string,
    init: RequestInit,
  ): Promise<Result<Workflow, CompanyApiFailure>> {
    const body = await this.call(url, init);
    if (!body.ok) return body;
    const workflow = isObject(body.value) ? toWorkflow(body.value.workflow) : null;
    return workflow ? ok(workflow) : err(UNAVAILABLE);
  }

  /** Corps JSON d'un succès (illisible : indisponible), sinon l'échec. */
  private async call(url: string, init: RequestInit): Promise<Result<unknown, CompanyApiFailure>> {
    const reply = await this.send(url, init);
    if (!reply.ok) return reply;
    return reply.value.body === null ? err(UNAVAILABLE) : ok(reply.value.body);
  }

  private send(url: string, init: RequestInit) {
    return sendJson(this.fetchFn, url, init);
  }
}
