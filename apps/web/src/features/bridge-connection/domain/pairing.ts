import { PAIRING_CODE_PATTERN } from "@open-space/shared/domain";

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
/**
 * Taille maximale du token, en octets UTF-8 de son encodage JSON (guillemets et échappements
 * compris), c'est-à-dire sa place réelle dans `app.hello`. Le bridge refuse tout message de plus
 * de 4 Ko avant appairage : 1024 octets laissent une large marge pour le reste du message. Un token
 * généré par le bridge fait 43 caractères base64url.
 */
export const MAX_TOKEN_BYTES = 1024;

/** Nombre d'octets UTF-8 d'une chaîne (calcul pur, sans API du navigateur). */
function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

/** Le token (rogné), une fois encodé dans `app.hello`, dépasse la taille acceptée par le bridge. */
export function isTokenTooLong(token: string): boolean {
  return utf8ByteLength(JSON.stringify(token.trim())) > MAX_TOKEN_BYTES;
}

/** Construit un appairage valide (token rogné non vide et borné, port valide), sinon `null`. */
export function createPairing(token: string, port: number): Pairing | null {
  const cleanToken = token.trim();
  if (!cleanToken || isTokenTooLong(cleanToken) || !isValidPort(port)) return null;
  return { token: cleanToken, port };
}

/** Ce que l'utilisateur a saisi : un code d'appairage court (canonique) ou un long token. */
export type PairingInput = { kind: "code"; code: string } | { kind: "token"; token: string };

/** Confusions de lecture corrigées dans un code : O -> 0, I et L -> 1 (l'alphabet n'a ni O, I, L). */
const LOOK_ALIKES: Readonly<Record<string, string>> = { O: "0", I: "1", L: "1" };

/** Forme canonique d'un code saisi : majuscules, sans espaces ni tirets, confusions corrigées. */
function normalizeCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replace(/[OIL]/g, (char) => LOOK_ALIKES[char]!);
}

/**
 * Interprète la saisie du guide. Une fois normalisée, une saisie de six caractères de l'alphabet
 * est un code d'appairage ; sinon ce sont les règles du token (rogné, non vide, borné). `null` si
 * la saisie est vide ou si le token est trop long.
 */
export function parsePairingInput(raw: string): PairingInput | null {
  const code = normalizeCode(raw);
  if (PAIRING_CODE_PATTERN.test(code)) return { kind: "code", code };
  const token = raw.trim();
  if (!token || isTokenTooLong(token)) return null;
  return { kind: "token", token };
}

/** Code court saisi, sous sa forme canonique ; `null` s'il est vide ou mal formé (#252). */
export function pairingCodeFrom(raw: string): string | null {
  const parsed = parsePairingInput(raw);
  return parsed?.kind === "code" ? parsed.code : null;
}

/**
 * Appairage affiché après une demande de connexion. Un token saisi remplace l'ancien ; un
 * appairage par code (`token` nul) garde l'ancien token, toujours enregistré tant qu'aucun `paired`
 * ne le remplace : l'état affiché reflète le stockage.
 */
export function pairingAfterConnect(
  previous: Pairing,
  request: { port: number; token: string | null },
): Pairing {
  return { port: request.port, token: request.token ?? previous.token };
}
