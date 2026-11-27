import type { Id, ToolApprovalPolicy } from "@open-space/shared/domain";
import type {
  AgentRevisionRequest,
  HireAgentRequest,
  OrganisationApi,
  OrganisationApiFailure,
} from "../application/organisation-api";
import type { Agent } from "../domain/agent";
import type { TaskAssignment } from "../domain/dispatch";
import { isAmbiance } from "../domain/ambiance";
import { floorSlot, type FloorSlot } from "../domain/floor-slot";
import type { Office, OfficeChanges, OfficeDraft } from "../domain/office";
import { err, ok, type Result } from "../domain/result";
import type { AliveSession } from "../domain/task";
import type { TaskLifecycleEvent } from "../domain/task-lifecycle";

/** Sous-ensemble de `fetch` utilisé ici (injectable dans les tests). */
export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/** Au-delà, l'API est considérée indisponible (la page ne doit pas rester en chargement). */
const TIMEOUT_MS = 10_000;
const UNAVAILABLE: OrganisationApiFailure = { kind: "unavailable" };
const TOOL_APPROVALS: readonly ToolApprovalPolicy[] = ["ask_always", "auto_read_only"];

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null;
const isString = (value: unknown): value is string => typeof value === "string";
const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const isInteger = (value: unknown): value is number => Number.isInteger(value);
/** Couleur d'agent attendue par le domaine (`#rrggbb`). */
const isToolApproval = (value: unknown): value is ToolApprovalPolicy =>
  TOOL_APPROVALS.includes(value as ToolApprovalPolicy);
const COLOR = /^#[0-9a-fA-F]{6}$/;

/** Emplacement `{ x, y }` valide (entiers dans les bornes de l'étage), comme le domaine. */
function toSlot(raw: unknown): FloorSlot | null {
  if (!isObject(raw) || !isNumber(raw.x) || !isNumber(raw.y)) return null;
  const slot = floorSlot(raw.x, raw.y);
  return slot.ok ? slot.value : null;
}

function toOffice(raw: unknown): Office | null {
  if (!isObject(raw)) return null;
  const { id, name, workingDirectory, seats, ambiance, createdAt, updatedAt } = raw;
  if (!isString(id) || !isString(name) || !isString(workingDirectory)) return null;
  if (!isInteger(seats) || !isNumber(createdAt) || !isNumber(updatedAt)) return null;
  if (!isString(ambiance) || !isAmbiance(ambiance)) return null;
  const slot = toSlot(raw.slot);
  if (!slot) return null;
  return { id, name, workingDirectory, seats, slot, ambiance, createdAt, updatedAt };
}

function toAgent(raw: unknown): Agent | null {
  if (!isObject(raw)) return null;
  const { id, name, role, systemPrompt, allowedTools, toolApproval, model, officeId, appearance } =
    raw;
  const { createdAt, updatedAt } = raw;
  if (!isString(id) || !isString(name) || !isString(role)) return null;
  if (!isString(systemPrompt) || !isString(model)) return null;
  if (!Array.isArray(allowedTools) || !allowedTools.every(isString)) return null;
  if (!isToolApproval(toolApproval)) return null;
  if (officeId !== null && !isString(officeId)) return null;
  if (!isObject(appearance) || !isString(appearance.color) || !COLOR.test(appearance.color)) {
    return null;
  }
  if (!isNumber(createdAt) || !isNumber(updatedAt)) return null;
  return {
    id,
    name,
    role,
    systemPrompt,
    allowedTools,
    toolApproval,
    model,
    officeId,
    appearance: { color: appearance.color },
    createdAt,
    updatedAt,
  };
}

/** Affectation `task.assign` (sans `type`) : forme exacte, sinon `null`. */
function toAssignment(raw: unknown): TaskAssignment | null {
  if (!isObject(raw)) return null;
  const { taskId, attemptId, agent, workingDirectory, prompt } = raw;
  if (!isString(taskId) || !isString(attemptId)) return null;
  if (!isString(workingDirectory) || !isString(prompt)) return null;
  if (!isObject(agent)) return null;
  const { id, name, systemPrompt, allowedTools, toolApproval, model } = agent;
  if (!isString(id) || !isString(name) || !isString(systemPrompt) || !isString(model)) return null;
  if (!Array.isArray(allowedTools) || !allowedTools.every(isString)) return null;
  if (!isToolApproval(toolApproval)) return null;
  return {
    taskId,
    attemptId,
    agent: { id, name, systemPrompt, allowedTools: [...allowedTools], toolApproval, model },
    workingDirectory,
    prompt,
  };
}

/** Événement du domaine → DTO relayé à `POST /api/bridge-events` (`resultTruncated` devient `truncated`). */
function toBridgeEvent(event: TaskLifecycleEvent): Json {
  const { taskId, agentId, attemptId } = event;
  switch (event.type) {
    case "started":
      return { type: "task.started", taskId, agentId, attemptId };
    case "completed":
      return {
        type: "task.completed",
        taskId,
        agentId,
        attemptId,
        result: event.result,
        truncated: event.resultTruncated,
        usage: event.usage,
      };
    case "failed":
      return {
        type: "task.failed",
        taskId,
        agentId,
        attemptId,
        reason: event.reason,
        message: event.message,
        ...(event.usage === null ? {} : { usage: event.usage }),
      };
    case "rejected":
      return {
        type: "task.rejected",
        taskId,
        agentId,
        attemptId,
        reason: event.reason,
        message: event.message,
      };
  }
}

/** Corps d'erreur `{ error: { code, message, field? } }` de l'API, ou `null` s'il est illisible. */
function toRejection(body: unknown): OrganisationApiFailure | null {
  if (!isObject(body) || !isObject(body.error)) return null;
  const { code, message, field } = body.error;
  if (!isString(code) || !isString(message)) return null;
  return { kind: "rejected", code, message, ...(isString(field) ? { field } : {}) };
}

/**
 * Convertit chaque élément ; `null` si l'un est mal formé, si deux éléments ont le même `id` ou la
 * même clé d'unicité supplémentaire (`uniqueKey`, ex. l'emplacement d'un bureau).
 */
function mapAll<T extends { id: string }>(
  raw: unknown,
  convert: (item: unknown) => T | null,
  uniqueKey?: (item: T) => string,
): T[] | null {
  if (!Array.isArray(raw)) return null;
  const items = raw.map(convert);
  if (!items.every((item): item is T => item !== null)) return null;
  const distinct = (key: (item: T) => string) => new Set(items.map(key)).size === items.length;
  if (!distinct((item) => item.id)) return null;
  return uniqueKey === undefined || distinct(uniqueKey) ? items : null;
}

/** Adapter sortant : l'API locale de l'Organisation par `fetch` (même origine par défaut). */
export class HttpOrganisationApi implements OrganisationApi {
  constructor(
    private readonly fetchFn: FetchLike,
    private readonly baseUrl = "",
  ) {}

  async listOffices(): Promise<Result<readonly Office[], OrganisationApiFailure>> {
    const body = await this.read("/api/offices");
    const offices = isObject(body)
      ? mapAll(body.offices, toOffice, ({ slot }) => `${slot.x},${slot.y}`)
      : null;
    return offices ? ok(offices) : err(UNAVAILABLE);
  }

  async listAgents(): Promise<Result<readonly Agent[], OrganisationApiFailure>> {
    const body = await this.read("/api/agents");
    const agents = isObject(body) ? mapAll(body.agents, toAgent) : null;
    return agents ? ok(agents) : err(UNAVAILABLE);
  }

  async listFreeSlots(): Promise<Result<readonly FloorSlot[], OrganisationApiFailure>> {
    const body = await this.read("/api/offices/free-slots");
    const slots =
      isObject(body) && Array.isArray(body.slots) ? body.slots.map((raw) => toSlot(raw)) : null;
    if (!slots || !slots.every((slot) => slot !== null)) return err(UNAVAILABLE);
    // Jamais vide (l'étage a toujours une cellule libre) ni de doublon : sinon, réponse suspecte.
    const distinct = new Set(slots.map((slot) => `${slot.x},${slot.y}`)).size === slots.length;
    return slots.length > 0 && distinct ? ok(slots) : err(UNAVAILABLE);
  }

  async createOffice(draft: OfficeDraft): Promise<Result<Office, OrganisationApiFailure>> {
    const body = await this.send("POST", "/api/offices", draft, "la création a été refusée");
    if (!body.ok) return body;
    const office = isObject(body.value) ? toOffice(body.value.office) : null;
    return office ? ok(office) : err(UNAVAILABLE);
  }

  async updateOffice(
    officeId: Id,
    changes: OfficeChanges,
  ): Promise<Result<Office, OrganisationApiFailure>> {
    const body = await this.send(
      "PATCH",
      `/api/offices/${encodeURIComponent(officeId)}`,
      changes,
      "la modification a été refusée",
    );
    if (!body.ok) return body;
    const office = isObject(body.value) ? toOffice(body.value.office) : null;
    return office ? ok(office) : err(UNAVAILABLE);
  }

  async closeOffice(officeId: Id): Promise<Result<void, OrganisationApiFailure>> {
    const body = await this.send(
      "DELETE",
      `/api/offices/${encodeURIComponent(officeId)}`,
      undefined,
      "la fermeture a été refusée",
    );
    return body.ok ? ok(undefined) : body;
  }

  async hireAgent(request: HireAgentRequest): Promise<Result<Agent, OrganisationApiFailure>> {
    const body = await this.send("POST", "/api/agents", request, "le recrutement a été refusé");
    if (!body.ok) return body;
    const agent = isObject(body.value) ? toAgent(body.value.agent) : null;
    return agent ? ok(agent) : err(UNAVAILABLE);
  }

  async reviseAgent(
    agentId: Id,
    { changes, officeId }: AgentRevisionRequest,
  ): Promise<Result<Agent, OrganisationApiFailure>> {
    const body = await this.send(
      "PATCH",
      `/api/agents/${encodeURIComponent(agentId)}`,
      { ...changes, ...(officeId === undefined ? {} : { officeId }) },
      "la modification a été refusée",
    );
    if (!body.ok) return body;
    const agent = isObject(body.value) ? toAgent(body.value.agent) : null;
    return agent ? ok(agent) : err(UNAVAILABLE);
  }

  async dismissAgent(agentId: Id): Promise<Result<void, OrganisationApiFailure>> {
    const body = await this.send(
      "DELETE",
      `/api/agents/${encodeURIComponent(agentId)}`,
      undefined,
      "le renvoi a été refusé",
    );
    return body.ok ? ok(undefined) : body;
  }

  async relayLifecycleEvent(
    event: TaskLifecycleEvent,
  ): Promise<Result<{ readonly outcome: "applied" | "ignored" }, OrganisationApiFailure>> {
    const body = await this.send(
      "POST",
      "/api/bridge-events",
      toBridgeEvent(event),
      "le relais a été refusé",
    );
    if (!body.ok) return body;
    const outcome = isObject(body.value) ? body.value.outcome : null;
    return outcome === "applied" || outcome === "ignored" ? ok({ outcome }) : err(UNAVAILABLE);
  }

  async claimTasks(
    capacity: number,
  ): Promise<Result<readonly TaskAssignment[], OrganisationApiFailure>> {
    const body = await this.send(
      "POST",
      "/api/tasks/dispatch",
      { capacity },
      "la réservation a été refusée",
    );
    if (!body.ok) return body;
    const raw = isObject(body.value) ? body.value.assignments : null;
    if (!Array.isArray(raw)) return err(UNAVAILABLE);
    const assignments = raw.map(toAssignment);
    if (!assignments.every((assignment) => assignment !== null)) return err(UNAVAILABLE);
    // Une tâche n'est affectée qu'une fois par réponse : un doublon rend la réponse suspecte.
    const distinct = new Set(assignments.map((assignment) => assignment.taskId)).size;
    return distinct === assignments.length ? ok(assignments) : err(UNAVAILABLE);
  }

  async reconcile(
    alive: readonly AliveSession[],
  ): Promise<Result<{ readonly lost: readonly Id[] }, OrganisationApiFailure>> {
    const body = await this.send(
      "POST",
      "/api/tasks/reconcile",
      { alive: alive.map(({ taskId, attemptId }) => ({ taskId, attemptId })) },
      "la réconciliation a été refusée",
    );
    if (!body.ok) return body;
    const lost = isObject(body.value) ? body.value.lost : null;
    return Array.isArray(lost) && lost.every(isString) ? ok({ lost }) : err(UNAVAILABLE);
  }

  /**
   * Écriture JSON (POST, PATCH, DELETE) : le corps d'un succès (`null` pour un 204), sinon l'échec.
   * 503 (API désactivée), erreurs serveur, réseau et délai : indisponible (la requête a pu aboutir :
   * l'appelant relit la liste) ; un refus 4xx porte le message de l'API.
   */
  private async send(
    method: "POST" | "PATCH" | "DELETE",
    path: string,
    payload: unknown,
    refusal: string,
  ): Promise<Result<unknown, OrganisationApiFailure>> {
    let response: Response;
    try {
      response = await this.fetchFn(`${this.baseUrl}${path}`, {
        method,
        cache: "no-store",
        ...(payload === undefined
          ? {}
          : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      return err(UNAVAILABLE);
    }
    const body = await response.json().catch(() => null);
    if (response.ok) return ok(body);
    if (response.status >= 500) return err(UNAVAILABLE);
    return err(
      toRejection(body) ?? {
        kind: "rejected",
        code: "unexpected_response",
        message: `Réponse inattendue : ${refusal}.`,
      },
    );
  }

  /** JSON d'une lecture réussie ; `null` pour tout échec (réseau, statut d'erreur, JSON invalide). */
  private async read(path: string): Promise<unknown> {
    try {
      const response = await this.fetchFn(`${this.baseUrl}${path}`, {
        cache: "no-store",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      return response.ok ? await response.json() : null;
    } catch {
      return null;
    }
  }
}
