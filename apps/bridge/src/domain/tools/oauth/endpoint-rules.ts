import { LOCAL_TOOL_HOSTS } from "@open-space/shared/domain";

const isLocalHost = (hostname: string): boolean => LOCAL_TOOL_HOSTS.includes(hostname);

function parse(url: string): URL | undefined {
  try {
    return new URL(url);
  } catch {
    return undefined;
  }
}

/**
 * Adresse d'un serveur d'autorisation ou d'un de ses points d'accès : `https:` sans identifiants ni
 * fragment. Seule exception : `http:` vers une adresse de bouclage, et seulement si le connecteur
 * lui-même est local (`LOCAL_TOOL_HOSTS`). Un connecteur distant ne peut donc jamais faire parler le
 * bridge à un service de cet ordinateur.
 */
export function isAcceptableEndpoint(endpoint: string, connectorUrl: string): boolean {
  const url = parse(endpoint);
  if (!url || url.username !== "" || url.password !== "" || url.hash !== "") return false;
  if (url.protocol === "https:") return true;
  if (url.protocol !== "http:" || !isLocalHost(url.hostname)) return false;
  const connector = parse(connectorUrl);
  return connector !== undefined && isLocalHost(connector.hostname);
}

/** Forme canonique d'une ressource (RFC 8707) : hôte en minuscules, port par défaut et chemin vide normalisés. */
export function canonicalResource(url: string): string | undefined {
  const parsed = parse(url);
  if (!parsed || (parsed.protocol !== "https:" && parsed.protocol !== "http:")) return undefined;
  parsed.hash = "";
  return parsed.href;
}

/** Deux adresses désignent la même ressource : égalité stricte des formes canoniques. */
export function sameResource(a: string, b: string): boolean {
  const left = canonicalResource(a);
  return left !== undefined && left === canonicalResource(b);
}
