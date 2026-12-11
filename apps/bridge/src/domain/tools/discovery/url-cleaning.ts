import {
  LOCAL_TOOL_HOSTS,
  SECRET_IN_COMMAND,
  MAX_TOOL_URL_LENGTH,
  SECRET_PARAMETER_NAME,
  TOOL_CONTROL_CHARACTERS,
} from "@open-space/shared/domain";

export type CleanedUrl =
  | { ok: true; url: string; removedSecrets: number }
  | { ok: false; refusal: "invalid_url" | "too_long" };

const looksLikeSecret = (value: string): boolean => SECRET_IN_COMMAND.test(value);

function decoded(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** Un segment du chemin (décodé) ressemble-t-il à un jeton ? Le chemin entier l'est aussi, pour `Bearer x`. */
function pathHoldsSecret(pathname: string): boolean {
  const text = decoded(pathname);
  return looksLikeSecret(text) || text.split("/").some(looksLikeSecret);
}

/**
 * Nettoie l'URL d'un serveur distant avant de la proposer : retire les identifiants (`user:pass@`),
 * le fragment non vide et les paramètres de requête nommés comme un secret (`SECRET_PARAMETER_NAME`),
 * et compte ce qui a été retiré (ces parties restent sur l'ordinateur). Une référence `${VAR}` n'est
 * JAMAIS remplacée : l'URL qui en contient est refusée. `https:` exigé (`http:` seulement vers cet
 * ordinateur). Une valeur de requête qui ressemble à un jeton (`SECRET_IN_COMMAND`) est retirée quel
 * que soit le nom du paramètre ; un jeton reconnu dans le CHEMIN (décodé, segment par segment) fait
 * refuser l'URL. Un secret sans forme reconnaissable reste indétectable (filet, pas garantie).
 */
export function cleanDiscoveredUrl(raw: string): CleanedUrl {
  if (TOOL_CONTROL_CHARACTERS.test(raw) || raw.includes("${")) {
    return { ok: false, refusal: "invalid_url" };
  }
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return { ok: false, refusal: "invalid_url" };
  }
  const local = url.protocol === "http:" && LOCAL_TOOL_HOSTS.includes(url.hostname);
  if ((url.protocol !== "https:" && !local) || url.hostname === "") {
    return { ok: false, refusal: "invalid_url" };
  }
  if (pathHoldsSecret(url.pathname)) return { ok: false, refusal: "invalid_url" };
  let removedSecrets = 0;
  if (url.username !== "" || url.password !== "") {
    removedSecrets += 1;
    url.username = "";
    url.password = "";
  }
  if (url.hash !== "") removedSecrets += 1;
  url.hash = "";
  const pairs = [...url.searchParams.entries()];
  const kept = pairs.filter(
    ([name, value]) => !SECRET_PARAMETER_NAME.test(name) && !looksLikeSecret(value),
  );
  if (kept.length !== pairs.length) {
    removedSecrets += pairs.length - kept.length;
    url.search = new URLSearchParams(kept).toString();
  }
  if (url.href.length > MAX_TOOL_URL_LENGTH) return { ok: false, refusal: "too_long" };
  return { ok: true, url: url.href, removedSecrets };
}
