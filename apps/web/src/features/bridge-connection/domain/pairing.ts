/** Appairage : token affiché par le bridge et port sur lequel il écoute. */
export interface Pairing {
  token: string;
  port: number;
}

/** Appairage tel que persisté : le token peut avoir été oublié, le port n'est pas toujours connu. */
export interface SavedPairing {
  token: string;
  port: number | null;
}

export function isValidPort(port: number): boolean {
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

/**
 * Longueur maximale d'un token. Le bridge ferme en 1009 les messages de plus de 4 Ko avant
 * l'appairage : 1024 caractères laissent une large marge à `app.hello` (enveloppe + token) sous
 * cette limite, et un token généré par le bridge n'en fait que 43.
 */
export const MAX_TOKEN_LENGTH = 1024;

/** Le token (rogné) dépasse la longueur acceptée par le bridge. */
export function isTokenTooLong(token: string): boolean {
  return token.trim().length > MAX_TOKEN_LENGTH;
}

/** Construit un appairage valide (token rogné non vide et borné, port valide), sinon `null`. */
export function createPairing(token: string, port: number): Pairing | null {
  const cleanToken = token.trim();
  if (!cleanToken || isTokenTooLong(cleanToken) || !isValidPort(port)) return null;
  return { token: cleanToken, port };
}
