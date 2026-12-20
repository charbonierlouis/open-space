/**
 * Client OAuth préenregistré (#286) : l'utilisateur a créé une application chez le service (qui refuse
 * l'enregistrement dynamique) et en donne l'identifiant, avec un secret facultatif. Il déclare chez le
 * service l'adresse de retour FIXE ci-dessous : elle ne change jamais, contrairement à celle du
 * parcours avec enregistrement automatique (port éphémère, chemin aléatoire).
 */

/**
 * Port de retour constant (hors plage des ports courants, au-dessus de 1024 : aucun droit requis).
 * Si un autre programme l'occupe, la connexion le dit clairement (le port n'est pas réglable : c'est
 * l'adresse que l'utilisateur déclare chez le service).
 */
export const PREREGISTERED_REDIRECT_PORT = 38417;

/** Chemin fixe de l'adresse de retour (usage unique, `state` et PKCE `S256` protègent le retour). */
export const PREREGISTERED_REDIRECT_PATH = "/oauth/callback";

/** Adresse de retour exacte à déclarer chez le service. Toujours sur 127.0.0.1. */
export const PREREGISTERED_REDIRECT_URI = `http://127.0.0.1:${PREREGISTERED_REDIRECT_PORT}${PREREGISTERED_REDIRECT_PATH}`;

export const MAX_CLIENT_ID_LENGTH = 1_024;
export const MAX_CLIENT_SECRET_LENGTH = 4_096;

export interface PreregisteredOAuthClient {
  clientId: string;
  /** Absent : client public (PKCE seul). */
  clientSecret?: string;
}

export type PreregisteredOAuthClientResult =
  { ok: true; client: PreregisteredOAuthClient } | { ok: false; message: string };

// eslint-disable-next-line no-control-regex -- le motif cible précisément les caractères de contrôle
const CONTROL = /[\u0000-\u001f\u007f]/;
const WHITESPACE = /\s/;

const refuse = (message: string): PreregisteredOAuthClientResult => ({ ok: false, message });

/**
 * Client saisi sur l'ordinateur. Identifiant : non vide, borné, sans espace ni caractère de contrôle.
 * Secret : facultatif (vide = client public), borné, sans caractère de contrôle ; il est ROGNÉ
 * (espaces et retours à la ligne d'un copier-coller), comme l'identifiant. Les messages de refus
 * ne reprennent jamais la saisie.
 */
export function preregisteredOAuthClient(
  clientId: string,
  clientSecret: string | undefined,
): PreregisteredOAuthClientResult {
  const id = clientId.trim();
  if (id === "") return refuse("identifiant client vide");
  if (id.length > MAX_CLIENT_ID_LENGTH) return refuse("identifiant client trop long");
  if (CONTROL.test(id) || WHITESPACE.test(id)) {
    return refuse("l'identifiant client contient une espace ou un caractère de contrôle");
  }
  const secret = clientSecret?.trim() ?? "";
  if (secret.length > MAX_CLIENT_SECRET_LENGTH) return refuse("secret client trop long");
  if (CONTROL.test(secret)) return refuse("le secret client contient un caractère de contrôle");
  return {
    ok: true,
    client: { clientId: id, ...(secret === "" ? {} : { clientSecret: secret }) },
  };
}
