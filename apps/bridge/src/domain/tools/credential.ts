/**
 * Identifiant local saisi sur l'ordinateur (jamais dans le protocole) pendant l'accord d'un ajout de
 * connecteur à Claude Code (#290) :
 *  - `headers` : en-têtes d'un connecteur distant (`Authorization: Bearer …` par défaut) ;
 *  - `env` : variables d'environnement secrètes d'une commande locale.
 * Il ne transite que par l'entrée standard de `claude mcp add-json` : le bridge ne le range plus.
 */
export type Credential =
  | { kind: "headers"; headers: Record<string, string> }
  | { kind: "env"; env: Record<string, string> };

/** Identifiant saisi par l'utilisateur sur l'ordinateur (clé d'accès, variables). */
export type TypedCredential = Credential;

export type CredentialInput =
  { ok: true; credential: TypedCredential | undefined } | { ok: false; message: string };

/**
 * Clé d'état d'un outil relié : identifiant ET empreinte exacte. Une référence modifiée n'hérite
 * jamais de l'état de l'ancienne.
 */
export function credentialKey(toolId: string, fingerprint: string): string {
  return `${toolId}@${fingerprint}`;
}

/** Variables d'environnement secrètes saisies au plus pour un même ajout. */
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
