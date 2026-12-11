export interface AuthorizationRequest {
  authorizationEndpoint: string;
  clientId: string;
  /** Adresse de retour : `http://127.0.0.1:<port>/…` (RFC 8252). */
  redirectUri: string;
  state: string;
  /** Défi PKCE `S256` : le vérificateur ne quitte jamais le bridge avant l'échange du code. */
  codeChallenge: string;
  /** Ressource visée (RFC 8707) : l'URL du connecteur. */
  resource: string;
  scope?: string;
}

/** Adresse de retour acceptée : `http://127.0.0.1:<port>/…`, sans identifiants. */
export function isLoopbackRedirectUri(redirectUri: string): boolean {
  let url: URL;
  try {
    url = new URL(redirectUri);
  } catch {
    return false;
  }
  return (
    url.protocol === "http:" &&
    url.hostname === "127.0.0.1" &&
    url.port !== "" &&
    url.username === "" &&
    url.password === ""
  );
}

/**
 * Adresse de la page d'autorisation du service : code d'autorisation, PKCE `S256`, `state`,
 * `resource` et retour sur 127.0.0.1. Les paramètres réservés déjà présents sur le point d'accès
 * sont remplacés, jamais dupliqués. Lève si l'adresse de retour n'est pas un bouclage (jamais
 * attendu : elle vient du serveur de retour du bridge).
 */
export function buildAuthorizationUrl(request: AuthorizationRequest): string {
  if (!isLoopbackRedirectUri(request.redirectUri)) {
    throw new Error("redirect_uri : adresse de bouclage 127.0.0.1 avec port exigée");
  }
  const url = new URL(request.authorizationEndpoint);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", request.clientId);
  url.searchParams.set("redirect_uri", request.redirectUri);
  url.searchParams.set("state", request.state);
  url.searchParams.set("code_challenge", request.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("resource", request.resource);
  if (request.scope !== undefined && request.scope !== "") {
    url.searchParams.set("scope", request.scope);
  }
  return url.toString();
}
