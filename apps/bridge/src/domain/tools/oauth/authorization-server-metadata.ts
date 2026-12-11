import { isAcceptableEndpoint } from "./endpoint-rules";
import type { MetadataResult } from "./protected-resource-metadata";

/** Points d'accès retenus d'un serveur d'autorisation (RFC 8414). */
export interface AuthorizationServerMetadata {
  issuer: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  /** Absent : pas d'enregistrement dynamique du client (RFC 7591). */
  registrationEndpoint?: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined;

/**
 * Valide les métadonnées d'un serveur d'autorisation : `issuer` identique à celui interrogé, points
 * d'accès en `https` (sauf bouclage d'un connecteur local) et `S256` annoncé pour PKCE (refus sinon,
 * jamais de repli sur `plain`).
 */
export function parseAuthorizationServerMetadata(
  raw: unknown,
  context: { issuer: string; connectorUrl: string },
): MetadataResult<AuthorizationServerMetadata> {
  if (!isRecord(raw)) return { ok: false, reason: "invalid_document" };
  if (raw.issuer !== context.issuer) return { ok: false, reason: "issuer_mismatch" };
  const authorizationEndpoint = text(raw.authorization_endpoint);
  const tokenEndpoint = text(raw.token_endpoint);
  if (!authorizationEndpoint || !tokenEndpoint) return { ok: false, reason: "missing_endpoint" };
  const registrationEndpoint = text(raw.registration_endpoint);
  const endpoints = [authorizationEndpoint, tokenEndpoint, registrationEndpoint];
  if (
    endpoints.some(
      (endpoint) => endpoint !== undefined && !isAcceptableEndpoint(endpoint, context.connectorUrl),
    )
  ) {
    return { ok: false, reason: "insecure_endpoint" };
  }
  const methods = raw.code_challenge_methods_supported;
  if (!Array.isArray(methods) || !methods.includes("S256")) {
    return { ok: false, reason: "pkce_s256_required" };
  }
  return {
    ok: true,
    value: {
      issuer: context.issuer,
      authorizationEndpoint,
      tokenEndpoint,
      ...(registrationEndpoint ? { registrationEndpoint } : {}),
    },
  };
}

/**
 * Adresses où chercher les métadonnées d'un émetteur, dans l'ordre : RFC 8414 puis OpenID Connect
 * (insertion du chemin bien connu, puis ajout pour l'émetteur avec chemin).
 */
export function authorizationServerMetadataUrls(issuer: string): string[] {
  const url = new URL(issuer);
  const path = url.pathname === "/" ? "" : url.pathname.replace(/\/$/, "");
  const urls = [
    `${url.origin}/.well-known/oauth-authorization-server${path}`,
    `${url.origin}/.well-known/openid-configuration${path}`,
  ];
  if (path !== "") urls.push(`${url.origin}${path}/.well-known/openid-configuration`);
  return urls;
}
