/** Au-delà, l'en-tête est ignoré : une adresse de métadonnées n'a jamais cette taille. */
const MAX_VALUE_LENGTH = 2_048;

const TOKEN = /[^\s,="]+/y;

/** Valeur d'un paramètre d'authentification, entre guillemets (échappements `\x`) ou nue. */
function readValue(header: string, start: number): { value: string; next: number } {
  if (header[start] === '"') {
    let value = "";
    let i = start + 1;
    while (i < header.length && header[i] !== '"') {
      if (header[i] === "\\" && i + 1 < header.length) i += 1;
      value += header[i];
      i += 1;
    }
    return { value, next: i + 1 };
  }
  let i = start;
  while (i < header.length && !/[\s,]/.test(header[i]!)) i += 1;
  return { value: header.slice(start, i), next: i };
}

/**
 * Adresse des métadonnées de ressource protégée (RFC 9728, paramètre `resource_metadata`) du défi
 * `Bearer` d'un en-tête `WWW-Authenticate`. Le paramètre d'un défi d'un autre schéma est ignoré.
 * Valeur brute, NON fiable : à valider (https, hôte) avant toute requête.
 */
export function resourceMetadataUrlOf(header: string): string | undefined {
  let scheme: string | undefined;
  let i = 0;
  while (i < header.length) {
    while (i < header.length && /[\s,]/.test(header[i]!)) i += 1;
    TOKEN.lastIndex = i;
    const token = TOKEN.exec(header);
    if (!token) {
      i += 1;
      continue;
    }
    i += token[0].length;
    let j = i;
    while (j < header.length && /\s/.test(header[j]!)) j += 1;
    if (header[j] !== "=") {
      scheme = token[0].toLowerCase();
      continue;
    }
    const { value, next } = readValue(header, j + 1);
    i = next;
    if (scheme === "bearer" && token[0].toLowerCase() === "resource_metadata") {
      return value !== "" && value.length <= MAX_VALUE_LENGTH ? value : undefined;
    }
  }
  return undefined;
}
