/**
 * Identifiant local d'un outil, saisi dans le terminal du bridge (jamais dans le protocole) :
 *  - `headers` : en-têtes d'un connecteur distant (`Authorization: Bearer …` par défaut) ;
 *  - `env` : variables d'environnement secrètes d'une commande locale.
 */
export type Credential =
  | { kind: "headers"; headers: Record<string, string> }
  | { kind: "env"; env: Record<string, string> };

export type CredentialInput =
  { ok: true; credential: Credential | undefined } | { ok: false; message: string };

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
