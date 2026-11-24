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

/** Construit un appairage valide (token rogné non vide, port valide), sinon `null`. */
export function createPairing(token: string, port: number): Pairing | null {
  const cleanToken = token.trim();
  if (!cleanToken || !isValidPort(port)) return null;
  return { token: cleanToken, port };
}
