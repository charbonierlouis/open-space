/**
 * Identifiant local d'un outil, saisi dans le terminal du bridge (jamais dans le protocole) :
 *  - `headers` : en-têtes d'un connecteur distant (`Authorization: Bearer …` par défaut) ;
 *  - `env` : variables d'environnement secrètes d'une commande locale ;
 *  - `oauth` (#191) : jetons obtenus par la connexion OAuth d'un connecteur distant, produits par
 *    `ConnectToolWithOAuth` (jamais saisis) et injectés en `Authorization: Bearer` dans la session.
 */
export type Credential =
  | { kind: "headers"; headers: Record<string, string> }
  | { kind: "env"; env: Record<string, string> }
  | OAuthCredential;

/** Identifiant saisi par l'utilisateur sur l'ordinateur (clé d'accès, variables) : jamais `oauth`. */
export type TypedCredential = Extract<Credential, { kind: "headers" | "env" }>;

export interface OAuthCredential {
  kind: "oauth";
  accessToken: string;
  refreshToken?: string;
  /** Échéance du jeton d'accès (epoch ms) ; absente = inconnue, renouvelé seulement sur refus. */
  expiresAt?: number;
  scope?: string;
  /** Ressource RFC 8707 : URL canonique du connecteur, égale à l'URL de l'empreinte. */
  resource: string;
  /** Serveur d'autorisation retenu à la liaison : renouvellement sans nouvelle découverte. */
  authorizationServer: { issuer: string; tokenEndpoint: string };
  /** Client enregistré (RFC 7591), client public `token_endpoint_auth_method: "none"`. */
  client: { clientId: string; clientSecret?: string; clientSecretExpiresAt?: number };
}

export type CredentialInput =
  { ok: true; credential: TypedCredential | undefined } | { ok: false; message: string };

/** Jetons renvoyés par le serveur d'autorisation (déjà lus, valeurs NON fiables). */
export interface IssuedTokens {
  accessToken: string;
  refreshToken?: string;
  expiresInSeconds?: number;
  scope?: string;
}

export type OAuthCredentialResult =
  { ok: true; credential: OAuthCredential } | { ok: false; message: string };

/**
 * Clé de rangement : identifiant ET empreinte exacte. Une référence modifiée (autre URL, autre
 * commande) n'hérite jamais de la clé de l'ancienne.
 */
export function credentialKey(toolId: string, fingerprint: string): string {
  return `${toolId}@${fingerprint}`;
}

/** Variables d'environnement secrètes saisies au plus pour une même liaison. */
export const MAX_ENVIRONMENT_VARIABLES = 10;

const HEADER_NAME = /^[A-Za-z0-9-]+$/;
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
// eslint-disable-next-line no-control-regex -- le motif cible précisément les caractères de contrôle
const CONTROL = /[\u0000-\u001f\u007f]/;

const refuse = (message: string): CredentialInput => ({ ok: false, message });

/**
 * Identifiant d'un connecteur distant. `headerName` absent : `Authorization` avec `Bearer ` ajouté
 * si la valeur ne le porte pas déjà. Les messages de refus ne reprennent jamais la saisie.
 */
export function headerCredential(headerName: string | undefined, value: string): CredentialInput {
  const name = headerName?.trim() || "Authorization";
  if (!HEADER_NAME.test(name)) return refuse("nom d'en-tête invalide");
  const secret = value.trim();
  if (secret === "") return refuse("clé vide");
  if (CONTROL.test(secret)) return refuse("la clé contient un caractère de contrôle");
  const headerValue =
    name === "Authorization" && !/^bearer\s/i.test(secret) ? `Bearer ${secret}` : secret;
  return { ok: true, credential: { kind: "headers", headers: { [name]: headerValue } } };
}

/** Variables d'environnement d'une commande locale ; liste vide : pas d'identifiant. */
export function environmentCredential(
  entries: ReadonlyArray<readonly [name: string, value: string]>,
): CredentialInput {
  if (entries.length === 0) return { ok: true, credential: undefined };
  const env: Record<string, string> = {};
  for (const [name, value] of entries) {
    if (!ENV_NAME.test(name)) return refuse("nom de variable d'environnement invalide");
    if (CONTROL.test(value)) return refuse("une valeur contient un caractère de contrôle");
    env[name] = value;
  }
  return { ok: true, credential: { kind: "env", env } };
}

// eslint-disable-next-line no-control-regex -- le motif cible précisément les caractères de contrôle
const TOKEN_FORBIDDEN = /[\s\u0000-\u001f\u007f]/;

/** Jeton utilisable dans un en-tête : non vide, sans espace ni caractère de contrôle. */
const isUsableToken = (token: string): boolean => token !== "" && !TOKEN_FORBIDDEN.test(token);

const expiryOf = (now: number, seconds: number | undefined): { expiresAt?: number } =>
  seconds !== undefined && Number.isFinite(seconds) && seconds > 0
    ? { expiresAt: now + seconds * 1000 }
    : {};

/**
 * Identifiant `oauth` d'un connecteur après l'échange du code. Les messages de refus ne reprennent
 * jamais un jeton.
 */
export function oauthCredential(input: {
  token: IssuedTokens;
  now: number;
  resource: string;
  authorizationServer: OAuthCredential["authorizationServer"];
  client: OAuthCredential["client"];
}): OAuthCredentialResult {
  const { token } = input;
  if (!isUsableToken(token.accessToken)) return { ok: false, message: "jeton d'accès invalide" };
  if (token.refreshToken !== undefined && !isUsableToken(token.refreshToken)) {
    return { ok: false, message: "jeton de renouvellement invalide" };
  }
  return {
    ok: true,
    credential: {
      kind: "oauth",
      accessToken: token.accessToken,
      ...(token.refreshToken === undefined ? {} : { refreshToken: token.refreshToken }),
      ...expiryOf(input.now, token.expiresInSeconds),
      ...(token.scope === undefined ? {} : { scope: token.scope }),
      resource: input.resource,
      authorizationServer: input.authorizationServer,
      client: input.client,
    },
  };
}

/**
 * Identifiant après un renouvellement : nouveau jeton d'accès et nouvelle échéance ; le jeton de
 * renouvellement précédent est gardé si le serveur n'en renvoie pas (sinon rotation).
 */
export function renewedOAuthCredential(
  credential: OAuthCredential,
  renewal: { token: IssuedTokens; now: number },
): OAuthCredentialResult {
  const { token, now } = renewal;
  return oauthCredential({
    token: {
      accessToken: token.accessToken,
      ...((token.refreshToken ?? credential.refreshToken) === undefined
        ? {}
        : { refreshToken: token.refreshToken ?? credential.refreshToken! }),
      ...(token.expiresInSeconds === undefined ? {} : { expiresInSeconds: token.expiresInSeconds }),
      ...((token.scope ?? credential.scope) === undefined
        ? {}
        : { scope: token.scope ?? credential.scope! }),
    },
    now,
    resource: credential.resource,
    authorizationServer: credential.authorizationServer,
    client: credential.client,
  });
}

/** En-tête injecté dans la session d'un connecteur relié par OAuth. */
export function bearerHeadersOf(credential: OAuthCredential): Record<string, string> {
  return { Authorization: `Bearer ${credential.accessToken}` };
}
