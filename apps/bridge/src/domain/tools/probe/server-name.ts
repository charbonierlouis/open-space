import { MAX_TOOL_NAME_LENGTH } from "@open-space/shared/domain";
import { neutralizeControlCharacters } from "../../text/neutralize";

/** Au-delà, la chaîne annoncée par le serveur n'est pas retenue (jamais un texte démesuré). */
const MAX_RAW_NAME_LENGTH = 1_000;

/** Coupe à `max` unités UTF-16 (comme `.length` côté site), sans casser une paire de substitution. */
function cutToUtf16Length(text: string, max: number): string {
  let result = "";
  for (const character of text) {
    if (result.length + character.length > max) break;
    result += character;
  }
  return result;
}

const usable = (value: unknown): value is string =>
  typeof value === "string" && value.trim() !== "";

/**
 * Nom à proposer pour le serveur : `title` s'il est non vide, sinon `name`. Texte du serveur, NON
 * fiable : caractères de contrôle et de direction remplacés par un marqueur visible, blancs fusionnés
 * et retirés aux extrémités, coupé à `MAX_TOOL_NAME_LENGTH` unités UTF-16 (comme le site, sans casser une
 * paire de substitution). Rien d'exploitable : `undefined`.
 */
export function suggestServerName(serverInfo: {
  name?: unknown;
  title?: unknown;
}): string | undefined {
  const raw = usable(serverInfo.title)
    ? serverInfo.title
    : usable(serverInfo.name)
      ? serverInfo.name
      : undefined;
  if (raw === undefined || raw.length > MAX_RAW_NAME_LENGTH) return undefined;
  const clean = neutralizeControlCharacters(raw).replace(/\s+/g, " ").trim();
  const cut = cutToUtf16Length(clean, MAX_TOOL_NAME_LENGTH).trim();
  return cut === "" ? undefined : cut;
}
