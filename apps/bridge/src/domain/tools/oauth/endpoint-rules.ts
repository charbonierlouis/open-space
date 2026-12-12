import { isInternalHost, isLocalHost } from "../network-address";

function parse(url: string): URL | undefined {
  try {
    return new URL(url);
  } catch {
    return undefined;
  }
}

/**
 * Adresse d'un serveur d'autorisation ou d'un de ses points d'accès (`resource_metadata`, émetteur,
 * autorisation, enregistrement, jeton) : `https:` sans identifiants ni fragment.
 *  - connecteur DISTANT : jamais un hôte de `LOCAL_TOOL_HOSTS` ni une adresse littérale interne
 *    (bouclage, privée, lien-local) : il ne peut pas faire parler le bridge à un service de cet
 *    ordinateur ou du réseau local ;
 *  - connecteur LOCAL (`LOCAL_TOOL_HOSTS`) : `http:` accepté vers une adresse de bouclage ; `https:`
 *    accepté sauf vers une adresse interne hors `LOCAL_TOOL_HOSTS` (réseau privé, lien-local).
 */
export function isAcceptableEndpoint(endpoint: string, connectorUrl: string): boolean {
  const url = parse(endpoint);
  if (!url || url.username !== "" || url.password !== "" || url.hash !== "") return false;
  const connector = parse(connectorUrl);
  if (!connector) return false;
  if (!isLocalHost(connector.hostname)) {
    return url.protocol === "https:" && !isLocalHost(url.hostname) && !isInternalHost(url.hostname);
  }
  // Un connecteur local ne peut pas non plus faire sonder le réseau privé (SSRF) : seuls les hôtes de
  // `LOCAL_TOOL_HOSTS` restent permis parmi les adresses internes.
  if (url.protocol === "https:") return isLocalHost(url.hostname) || !isInternalHost(url.hostname);
  return url.protocol === "http:" && isLocalHost(url.hostname);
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
