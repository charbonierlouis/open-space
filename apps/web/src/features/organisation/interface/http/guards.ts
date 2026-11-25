import { apiError } from "./errors";

export interface GuardOptions {
  /** Vrai sur un déploiement Vercel (variable `VERCEL` définie) : l'API est alors désactivée. */
  readonly vercel: boolean;
}

const LOCAL_HOST = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i;
const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const BODY_METHODS = new Set(["POST", "PUT", "PATCH"]);

/**
 * Garde minimale, fail-closed (docs/architecture.md, « Sécurité ») : l'API n'a pas
 * d'authentification et ne doit être joignable que depuis le poste local. Renvoie la réponse de
 * refus, ou `null` si la requête peut continuer. Remplacée par l'authentification dans #6.
 */
export function guardRequest(request: Request, options: GuardOptions): Response | null {
  if (options.vercel) {
    return apiError("api_disabled", "L'API est désactivée sur un déploiement public (voir #6).");
  }
  const host = request.headers.get("host");
  if (host === null || !LOCAL_HOST.test(host)) {
    return apiError("forbidden_host", "Hôte refusé : l'API n'est accessible que localement.");
  }
  if (WRITE_METHODS.has(request.method)) {
    const origin = request.headers.get("origin");
    const site = request.headers.get("sec-fetch-site");
    if ((origin !== null && !sameHost(origin, host)) || (site !== null && site !== "same-origin")) {
      return apiError("forbidden_origin", "Origine refusée.");
    }
  }
  if (BODY_METHODS.has(request.method) && !isJson(request.headers.get("content-type"))) {
    return apiError("unsupported_media_type", "Le corps doit être du JSON (application/json).");
  }
  return null;
}

function sameHost(origin: string, host: string): boolean {
  try {
    return new URL(origin).host.toLowerCase() === host.toLowerCase();
  } catch {
    return false; // « null » ou valeur mal formée
  }
}

function isJson(contentType: string | null): boolean {
  return contentType?.split(";")[0]?.trim().toLowerCase() === "application/json";
}
