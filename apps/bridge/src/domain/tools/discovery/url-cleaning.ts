import {
  LOCAL_TOOL_HOSTS,
  MAX_TOOL_URL_LENGTH,
  SECRET_PARAMETER_NAME,
  TOOL_CONTROL_CHARACTERS,
} from "@open-space/shared/domain";

export type CleanedUrl =
  | { ok: true; url: string; removedSecrets: number }
  | { ok: false; refusal: "invalid_url" | "too_long" };

/**
 * Nettoie l'URL d'un serveur distant avant de la proposer : retire les identifiants (`user:pass@`),
 * le fragment non vide et les paramètres de requête nommés comme un secret (`SECRET_PARAMETER_NAME`),
 * et compte ce qui a été retiré (ces parties restent sur l'ordinateur). Une référence `${VAR}` n'est
 * JAMAIS remplacée : l'URL qui en contient est refusée. `https:` exigé (`http:` seulement vers cet
 * ordinateur). Un secret placé dans le CHEMIN de l'URL est indétectable (limite assumée).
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
  let removedSecrets = 0;
  if (url.username !== "" || url.password !== "") {
    removedSecrets += 1;
    url.username = "";
    url.password = "";
  }
  if (url.hash !== "") removedSecrets += 1;
  url.hash = "";
  const pairs = [...url.searchParams.entries()];
  const kept = pairs.filter(([name]) => !SECRET_PARAMETER_NAME.test(name));
  if (kept.length !== pairs.length) {
    removedSecrets += pairs.length - kept.length;
    url.search = new URLSearchParams(kept).toString();
  }
  if (url.href.length > MAX_TOOL_URL_LENGTH) return { ok: false, refusal: "too_long" };
  return { ok: true, url: url.href, removedSecrets };
}
