import type {
  CompanyAccess,
  CompanyApi,
  CompanyApiFailure,
  CompanyOutcome,
  CompanyView,
} from "../application/company-api";
import { err, ok, type Result } from "../domain/result";

/** Sous-ensemble de `fetch` utilisé ici (injectable dans les tests). */
export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

const TIMEOUT_MS = 10_000;
const UNAVAILABLE: CompanyApiFailure = { kind: "unavailable" };
const UNAUTHENTICATED: CompanyApiFailure = { kind: "unauthenticated" };
const OUTCOMES: readonly string[] = ["existing", "created", "claimed_legacy"];

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null;
const isString = (value: unknown): value is string => typeof value === "string";

function toCompany(raw: unknown): CompanyView | null {
  if (!isObject(raw)) return null;
  const { id, name, claimedLegacy, ceoAutoAssign, maxConcurrentAgents } = raw;
  if (!isString(id) || !isString(name) || typeof claimedLegacy !== "boolean") return null;
  if (typeof ceoAutoAssign !== "boolean") return null;
  if (typeof maxConcurrentAgents !== "number") return null;
  return { id, name, claimedLegacy, ceoAutoAssign, maxConcurrentAgents };
}

/** Adapter du port `CompanyApi` : `GET` / `PATCH /api/company` par `fetch` (même origine). */
export class HttpCompanyApi implements CompanyApi {
  constructor(private readonly fetchFn: FetchLike) {}

  async current(): Promise<Result<CompanyAccess, CompanyApiFailure>> {
    const body = await this.call({ cache: "no-store" });
    if (!body.ok) return body;
    if (!isObject(body.value)) return err(UNAVAILABLE);
    const company = toCompany(body.value.company);
    const outcome = body.value.outcome;
    if (!company || !isString(outcome) || !OUTCOMES.includes(outcome)) return err(UNAVAILABLE);
    return ok({ company, outcome: outcome as CompanyOutcome });
  }

  rename(name: string): Promise<Result<CompanyView, CompanyApiFailure>> {
    return this.patch({ name });
  }

  setCeoAutoAssign(enabled: boolean): Promise<Result<CompanyView, CompanyApiFailure>> {
    return this.patch({ ceoAutoAssign: enabled });
  }

  setAgentLimit(limit: number): Promise<Result<CompanyView, CompanyApiFailure>> {
    return this.patch({ maxConcurrentAgents: limit });
  }

  private async patch(changes: Json): Promise<Result<CompanyView, CompanyApiFailure>> {
    const body = await this.call({
      method: "PATCH",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(changes),
    });
    if (!body.ok) return body;
    const company = isObject(body.value) ? toCompany(body.value.company) : null;
    return company ? ok(company) : err(UNAVAILABLE);
  }

  /** Corps JSON d'un succès, sinon l'échec : 401 = pas de session, 4xx = refus, le reste = indisponible. */
  private async call(init: RequestInit): Promise<Result<unknown, CompanyApiFailure>> {
    let response: Response;
    try {
      response = await this.fetchFn("/api/company", {
        ...init,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      return err(UNAVAILABLE);
    }
    const body: unknown = await response.json().catch(() => null);
    if (response.ok) return body === null ? err(UNAVAILABLE) : ok(body);
    if (response.status === 401) return err(UNAUTHENTICATED);
    if ([400, 404, 409, 422].includes(response.status)) {
      const rejection = toRejection(body);
      if (rejection) return err(rejection);
    }
    return err(UNAVAILABLE);
  }
}

function toRejection(body: unknown): CompanyApiFailure | null {
  if (!isObject(body) || !isObject(body.error)) return null;
  const { code, message, field } = body.error;
  if (!isString(code) || !isString(message)) return null;
  return { kind: "rejected", code, message, ...(isString(field) ? { field } : {}) };
}
