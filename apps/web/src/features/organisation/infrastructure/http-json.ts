import type { CompanyApiFailure } from "../application/company-api";
import { err, ok, type Result } from "../domain/result";
import type { FetchLike } from "./http-company-api";

const TIMEOUT_MS = 10_000;

export type Json = Record<string, unknown>;
export const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null;
export const isString = (value: unknown): value is string => typeof value === "string";

export const UNAVAILABLE: CompanyApiFailure = { kind: "unavailable" };
export const JSON_HEADERS = { "Content-Type": "application/json" };

/**
 * Un appel JSON de l'API locale : 401 = pas de session, 400/404/409/422 = refus affichable (code, message
 * et champ), le reste (réseau, délai, 5xx) = indisponible. Le corps d'un succès est rendu tel quel (`null`
 * s'il est illisible).
 */
export async function sendJson(
  fetchFn: FetchLike,
  url: string,
  init: RequestInit,
): Promise<Result<{ body: unknown }, CompanyApiFailure>> {
  let response: Response;
  try {
    response = await fetchFn(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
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
