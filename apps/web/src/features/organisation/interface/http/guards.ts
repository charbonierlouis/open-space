import { apiError } from "./errors";

export interface GuardOptions {
  /** Vrai sur un déploiement Vercel (variable `VERCEL` définie) : l'API est alors désactivée. */
  readonly vercel: boolean;
  /**
   * Vrai quand une authentification protège l'API (Clerk configuré) : l'hôte local et l'absence de
   * Vercel ne sont alors plus exigés, l'identité de la session fait foi (401 sans session). Faux
   * (défaut) : mode développement local, l'API reste réservée au poste.
   */
  readonly authenticated?: boolean;
  /**
   * Origines supplémentaires admises pour les écritures (`OPEN_SPACE_ALLOWED_ORIGINS`), en forme
   * normalisée (`https://hôte[:port]`) : domaine personnalisé derrière un proxy qui réécrit `Host`.
   * Par défaut seule l'origine de l'hôte de la requête est admise.
   */
  readonly allowedOrigins?: readonly string[];
}

const LOCAL_HOST = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i;
const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const BODY_METHODS = new Set(["POST", "PUT", "PATCH"]);

/**
 * Garde minimale, fail-closed (docs/architecture.md, « Sécurité ») : sans authentification, l'API
 * ne doit être joignable que depuis le poste local. Avec Clerk (`authenticated`), l'identité
 * protège les données : les contrôles d'hôte et de Vercel sont levés, ceux des écritures
 * (origine, type de contenu) restent. Renvoie la réponse de refus, ou `null` si la requête peut
 * continuer.
 */
export function guardRequest(request: Request, options: GuardOptions): Response | null {
  const authenticated = options.authenticated === true;
  if (options.vercel && !authenticated) {
    return apiError("api_disabled", "L'API est désactivée sur un déploiement public (voir #6).");
  }
  const host = request.headers.get("host");
  if (host === null || (!authenticated && !LOCAL_HOST.test(host))) {
    return apiError("forbidden_host", "Hôte refusé : l'API n'est accessible que localement.");
  }
  if (!authenticated && relayedFromElsewhere(request.headers)) {
    return apiError("forbidden_host", "Hôte refusé : l'API n'est accessible que localement.");
  }
  if (WRITE_METHODS.has(request.method)) {
    const origin = request.headers.get("origin");
    const site = request.headers.get("sec-fetch-site");
    const originRefused =
      origin !== null && !sameHost(origin, host) && !isAllowedOrigin(origin, options);
    const siteRefused = site !== null && site !== "same-origin";
    // Authentifié par cookie (Clerk) : un navigateur dit toujours d'où vient une écriture (Origin
    // sur tout POST/PATCH/DELETE, Sec-Fetch-Site) ; sans aucun des deux, on refuse (fail-closed).
    const anonymous = authenticated && origin === null && site === null;
    if (originRefused || siteRefused || anonymous) {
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

function isAllowedOrigin(origin: string, options: GuardOptions): boolean {
  try {
    return options.allowedOrigins?.includes(new URL(origin).origin) ?? false;
  } catch {
    return false;
  }
}

/**
 * Vrai si un en-tête de relais (proxy inverse, tunnel) indique un client ou un hôte qui n'est pas
 * local. Ces en-têtes ne sont PAS fiables (un client direct peut les omettre ou les falsifier) : ce
 * n'est qu'un durcissement du mode développement, qui repose d'abord sur l'écoute en boucle locale
 * (`next dev -H localhost`). Appliqué uniquement sans authentification : sur Vercel, ils sont posés
 * par la plateforme et l'identité de la session fait foi.
 */
function relayedFromElsewhere(headers: Headers): boolean {
  const addresses = [
    ...list(headers.get("x-forwarded-for")),
    ...list(headers.get("x-real-ip")),
    ...list(headers.get("forwarded")).flatMap((element) =>
      element
        .split(";")
        .map((pair) => /^\s*for\s*=(.*)$/i.exec(pair)?.[1])
        .filter((value): value is string => value !== undefined),
    ),
  ];
  if (addresses.some((address) => !isLoopback(address))) return true;
  return list(headers.get("x-forwarded-host")).some((value) => !LOCAL_HOST.test(value));
}

const list = (value: string | null): string[] =>
  (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item !== "");

function isLoopback(raw: string): boolean {
  let value = raw.trim().replace(/^"|"$/g, "");
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(value);
  if (bracketed) value = bracketed[1] as string;
  else if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(value)) value = value.slice(0, value.lastIndexOf(":"));
  value = value.toLowerCase().replace(/^::ffff:/, "");
  return value === "::1" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(value);
}

function isJson(contentType: string | null): boolean {
  return contentType?.split(";")[0]?.trim().toLowerCase() === "application/json";
}
