import type { Id } from "@open-space/shared/domain";
import type { CompanyApiFailure } from "../application/company-api";
import type { WorkflowApi } from "../application/workflow-api";
import { err, ok, type Result } from "../domain/result";
import type { Continuation, Workflow, WorkflowDraft, WorkflowStep } from "../domain/workflow";
import type { FetchLike } from "./http-company-api";

const TIMEOUT_MS = 10_000;
const UNAVAILABLE: CompanyApiFailure = { kind: "unavailable" };

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null;
const isString = (value: unknown): value is string => typeof value === "string";

function toContinuation(raw: unknown): Continuation | null {
  if (!isObject(raw)) return null;
  if (raw.kind === "end") return { kind: "end" };
  if (raw.kind === "step" && isString(raw.stepId)) return { kind: "step", stepId: raw.stepId };
  return null;
}

function toStep(raw: unknown): WorkflowStep | null {
  if (!isObject(raw)) return null;
  const { id, title, instructions, agentId } = raw;
  if (![id, title, instructions].every(isString)) return null;
  // L'agent est nul pour un workflow par défaut (générique) ou une étape à réparer ; le champ est obligatoire.
  if (agentId !== null && !isString(agentId)) return null;
  const base = { id, title, instructions, agentId } as {
    id: string;
    title: string;
    instructions: string;
    agentId: string | null;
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

function toWorkflow(raw: unknown): Workflow | null {
  if (!isObject(raw) || !Array.isArray(raw.steps)) return null;
  const { id, name, description, startStepId, maxLoops, createdAt, updatedAt } = raw;
  if (![id, name, description, startStepId].every(isString)) return null;
  if (![maxLoops, createdAt, updatedAt].every((value) => typeof value === "number")) return null;
  if (raw.origin !== "builtin" && raw.origin !== "custom") return null;
  const steps = raw.steps.map(toStep);
  if (steps.some((step) => step === null)) return null;
  return {
    id,
    origin: raw.origin,
    name,
    description,
    startStepId,
    maxLoops,
    steps,
    createdAt,
    updatedAt,
  } as Workflow;
}

const JSON_HEADERS = { "Content-Type": "application/json" };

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

  /** 401 = pas de session, 400/404/409/422 = refus affichable, le reste = indisponible. */
  private async send(
    url: string,
    init: RequestInit,
  ): Promise<Result<{ body: unknown }, CompanyApiFailure>> {
    let response: Response;
    try {
      response = await this.fetchFn(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      return err(UNAVAILABLE);
    }
    const body: unknown = await response.json().catch(() => null);
    if (response.ok) return ok({ body });
    if (response.status === 401) return err({ kind: "unauthenticated" });
    if ([400, 404, 409, 422].includes(response.status) && isObject(body) && isObject(body.error)) {
      const { code, message, field } = body.error;
      if (isString(code) && isString(message)) {
        return err({ kind: "rejected", code, message, ...(isString(field) ? { field } : {}) });
      }
    }
    return err(UNAVAILABLE);
  }
}
