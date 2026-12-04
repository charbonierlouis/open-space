import { SECRET_PARAMETER_NAME } from "@open-space/shared/domain";
import { neutralizeControlCharacters } from "../text/neutralize";

/** Longueur maximale d'une URL affichable (alignée sur `MAX_BROWSER_URL_LENGTH` du protocole). */
export const DISPLAYABLE_URL_MAX_LENGTH = 2_048;

const UNREADABLE = "(adresse illisible)";
const MASK = "•••";

/** Valeur d'un paramètre nommé comme un secret remplacée par `•••` ; les autres restent intactes. */
function maskSearch(search: string): string {
  if (search === "" || search === "?") return "";
  const parts = search
    .slice(1)
    .split("&")
    .map((part) => {
      const equals = part.indexOf("=");
      const rawName = equals < 0 ? part : part.slice(0, equals);
      let name = rawName;
      try {
        name = decodeURIComponent(rawName);
      } catch {
        // Nom mal encodé : testé tel quel.
      }
      return SECRET_PARAMETER_NAME.test(name) ? `${rawName}=${MASK}` : part;
    });
  return `?${parts.join("&")}`;
}

/**
 * Seule forme d'URL que le bridge émet ou journalise : sans identifiants (`user:pass@`), sans
 * fragment (jetons de redirection OAuth), valeur des paramètres secrets masquée, bornée. Une URL
 * qui n'est ni `http(s):` ni `about:blank` n'est montrée que par son schéma (`javascript:…`) : elle
 * peut contenir du code ou des données.
 */
export function displayableUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return UNREADABLE;
  }
  let text: string;
  if (url.protocol === "http:" || url.protocol === "https:") {
    text = `${url.protocol}//${url.host}${url.pathname}${maskSearch(url.search)}`;
  } else if (url.href === "about:blank") {
    text = "about:blank";
  } else {
    text = `${url.protocol}…`;
  }
  text = neutralizeControlCharacters(text);
  return text.length > DISPLAYABLE_URL_MAX_LENGTH
    ? `${text.slice(0, DISPLAYABLE_URL_MAX_LENGTH - 1)}…`
    : text;
}
