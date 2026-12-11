import { isAcceptableEndpoint, sameResource } from "./endpoint-rules";

/** Métadonnées de ressource protégée retenues (RFC 9728). */
export interface ProtectedResourceMetadata {
  /** URL du connecteur (les métadonnées l'ont confirmée). */
  resource: string;
  authorizationServers: string[];
  scopes?: string[];
}

export type MetadataResult<T> = { ok: true; value: T } | { ok: false; reason: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const strings = (value: unknown): string[] | undefined =>
  Array.isArray(value) && value.every((entry) => typeof entry === "string")
    ? (value as string[])
    : undefined;

/**
 * Lit les métadonnées de ressource protégée. Le `resource` annoncé DOIT être l'URL du connecteur :
 * des métadonnées qui parlent d'une autre ressource ne valent pas pour celui-ci.
 */
export function parseProtectedResourceMetadata(
  raw: unknown,
  connectorUrl: string,
): MetadataResult<ProtectedResourceMetadata> {
  if (!isRecord(raw)) return { ok: false, reason: "invalid_document" };
  if (typeof raw.resource !== "string" || !sameResource(raw.resource, connectorUrl)) {
    return { ok: false, reason: "resource_mismatch" };
  }
  const servers = Array.isArray(raw.authorization_servers)
    ? raw.authorization_servers.filter(
        (entry): entry is string => typeof entry === "string" && entry !== "",
      )
    : [];
  if (servers.length === 0) return { ok: false, reason: "no_authorization_server" };
  const scopes = strings(raw.scopes_supported);
  return {
    ok: true,
    value: {
      resource: connectorUrl,
      authorizationServers: servers,
      ...(scopes ? { scopes } : {}),
    },
  };
}

/** Premier serveur d'autorisation annoncé qu'on accepte de contacter (https, ou loopback d'un connecteur local). */
export function chooseAuthorizationServer(
  servers: readonly string[],
  connectorUrl: string,
): string | undefined {
  return servers.find((server) => isAcceptableEndpoint(server, connectorUrl));
}

/** Emplacement bien connu des métadonnées d'un connecteur (RFC 9728 §3.1), sans `resource_metadata`. */
export function wellKnownResourceMetadataUrl(connectorUrl: string): string {
  const url = new URL(connectorUrl);
  const path = url.pathname === "/" ? "" : url.pathname;
  return `${url.origin}/.well-known/oauth-protected-resource${path}`;
}
