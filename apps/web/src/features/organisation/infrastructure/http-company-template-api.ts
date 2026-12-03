import type { CompanyApiFailure } from "../application/company-api";
import type {
  AppliedTemplateView,
  CompanyTemplateApi,
  CompanyTemplateView,
  TemplateAgentView,
  TemplateOfficeView,
} from "../application/company-template-api";
import { err, ok, type Result } from "../domain/result";
import type { ToolDraft } from "../domain/tool";
import type { FetchLike } from "./http-company-api";

const TIMEOUT_MS = 10_000;
const UNAVAILABLE: CompanyApiFailure = { kind: "unavailable" };

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null;
const isString = (value: unknown): value is string => typeof value === "string";

function toAgent(raw: unknown): TemplateAgentView | null {
  if (!isObject(raw)) return null;
  const { profileId, name, role, color } = raw;
  if (![profileId, name, role, color].every(isString)) return null;
  return { profileId, name, role, color } as TemplateAgentView;
}

function toOffice(raw: unknown): TemplateOfficeView | null {
  if (!isObject(raw) || !Array.isArray(raw.agents)) return null;
  const { key, name, ambiance } = raw;
  if (![key, name, ambiance].every(isString)) return null;
  const agents = raw.agents.map(toAgent);
  if (agents.some((agent) => agent === null)) return null;
  return { key, name, ambiance, agents } as TemplateOfficeView;
}

function toTemplate(raw: unknown): CompanyTemplateView | null {
  if (!isObject(raw) || !Array.isArray(raw.offices)) return null;
  const { id, name, description, icon } = raw;
  if (![id, name, description, icon].every(isString)) return null;
  const offices = raw.offices.map(toOffice);
  if (offices.some((office) => office === null)) return null;
  return { id, name, description, icon, offices } as CompanyTemplateView;
}

/** Adapter du port `CompanyTemplateApi` par `fetch` (même origine). */
export class HttpCompanyTemplateApi implements CompanyTemplateApi {
  constructor(private readonly fetchFn: FetchLike) {}

  async list(): Promise<Result<CompanyTemplateView[], CompanyApiFailure>> {
    const body = await this.call("/api/company-templates", { cache: "no-store" });
    if (!body.ok) return body;
    if (!isObject(body.value) || !Array.isArray(body.value.templates)) return err(UNAVAILABLE);
    const templates = body.value.templates.map(toTemplate);
    if (templates.some((template) => template === null)) return err(UNAVAILABLE);
    return ok(templates as CompanyTemplateView[]);
  }

  async apply(
    templateId: string,
    projects: Readonly<Record<string, string>>,
    tools: readonly ToolDraft[] = [],
  ): Promise<Result<AppliedTemplateView, CompanyApiFailure>> {
    const body = await this.call("/api/company/template", {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ templateId, projects, tools }),
    });
    if (!body.ok) return body;
    if (!isObject(body.value)) return err(UNAVAILABLE);
    const { offices, agents } = body.value;
    if (typeof offices !== "number" || typeof agents !== "number") return err(UNAVAILABLE);
    return ok({ offices, agents });
  }

  /** Corps JSON d'un succès, sinon l'échec : 401 = pas de session, 4xx = refus, le reste = indisponible. */
  private async call(url: string, init: RequestInit): Promise<Result<unknown, CompanyApiFailure>> {
    let response: Response;
    try {
      response = await this.fetchFn(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      return err(UNAVAILABLE);
    }
    const body: unknown = await response.json().catch(() => null);
    if (response.ok) return body === null ? err(UNAVAILABLE) : ok(body);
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
