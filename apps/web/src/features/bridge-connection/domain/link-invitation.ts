import { PAIRING_CODE_PATTERN } from "@open-space/shared/domain";
import { isValidPort } from "./pairing";

/**
 * Invitation à relier : ce que l'application de bureau met dans le fragment de l'URL
 * (`#code=K7M4QX&port=4317`). Le code est à usage unique, le port n'est pas secret.
 */
export interface LinkInvitation {
  readonly code: string;
  readonly port: number;
}

const PORT_PATTERN = /^[1-9][0-9]{0,4}$/;

/**
 * Lit le fragment (`location.hash`, dièse compris) : exactement `code` et `port`, chacun une seule
 * fois. Aucune normalisation : le code doit déjà être canonique, le port un entier décimal de 1 à
 * 65535. Toute autre forme renvoie `null` (rien ne doit alors être envoyé au bridge).
 */
export function parseLinkInvitation(hash: string): LinkInvitation | null {
  if (!hash.startsWith("#")) return null;
  const parts = hash.slice(1).split("&");
  if (parts.length !== 2) return null;
  const fields = new Map<string, string>();
  for (const part of parts) {
    const separator = part.indexOf("=");
    if (separator < 0) return null;
    const key = part.slice(0, separator);
    if (fields.has(key)) return null;
    fields.set(key, part.slice(separator + 1));
  }
  const code = fields.get("code");
  const rawPort = fields.get("port");
  if (code === undefined || rawPort === undefined) return null;
  if (!PAIRING_CODE_PATTERN.test(code) || !PORT_PATTERN.test(rawPort)) return null;
  const port = Number(rawPort);
  return isValidPort(port) ? { code, port } : null;
}
