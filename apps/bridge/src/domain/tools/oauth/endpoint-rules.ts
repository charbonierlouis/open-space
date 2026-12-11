import { LOCAL_TOOL_HOSTS } from "@open-space/shared/domain";

const isLocalHost = (hostname: string): boolean => LOCAL_TOOL_HOSTS.includes(hostname);

function parse(url: string): URL | undefined {
  try {
    return new URL(url);
  } catch {
    return undefined;
  }
}

/** IPv4 interne : 0/8, 10/8, 127/8, 169.254/16, 172.16/12, 192.168/16. */
function isInternalIpv4(a: number, b: number): boolean {
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
}

/** Groupes de 16 bits d'une IPv6 littérale (sans crochets) ; `undefined` si illisible. */
function ipv6Groups(address: string): number[] | undefined {
  let text = address;
  const dotted = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (dotted) {
    const [, a, b, c, d] = dotted.map(Number);
    text =
      text.slice(0, dotted.index) +
      ((a! << 8) | b!).toString(16) +
      ":" +
      ((c! << 8) | d!).toString(16);
  }
  const halves = text.split("::");
  if (halves.length > 2) return undefined;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 0) return undefined;
  const groups = [
    ...head,
    ...Array<string>(halves.length === 2 ? missing : 0).fill("0"),
    ...tail,
  ].map((g) => parseInt(g, 16));
  return groups.length === 8 && groups.every((g) => g >= 0 && g <= 0xffff) ? groups : undefined;
}

/**
 * Adresse littérale de bouclage, privée ou lien-local (IPv4 et IPv6, IPv4 mappées `::ffff:` ou
 * NAT64 comprises), ou nom `localhost`. Limite assumée : un NOM DNS qui résout vers une adresse
 * privée n'est pas détecté.
 */
export function isInternalHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  const v4 = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host);
  if (v4) return isInternalIpv4(Number(v4[1]), Number(v4[2]));
  if (!host.startsWith("[")) return false;
  const g = ipv6Groups(host.slice(1, -1));
  if (!g) return true;
  if (g.every((x) => x === 0) || (g.slice(0, 7).every((x) => x === 0) && g[7] === 1)) return true;
  if ((g[0]! & 0xfe00) === 0xfc00 || (g[0]! & 0xffc0) === 0xfe80) return true;
  const mapped = g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff;
  const compatible = g.slice(0, 6).every((x) => x === 0);
  const nat64 = g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0);
  return (mapped || compatible || nat64) && isInternalIpv4(g[6]! >> 8, g[6]! & 0xff);
}

/**
 * Adresse d'un serveur d'autorisation ou d'un de ses points d'accès (`resource_metadata`, émetteur,
 * autorisation, enregistrement, jeton) : `https:` sans identifiants ni fragment.
 *  - connecteur DISTANT : jamais un hôte de `LOCAL_TOOL_HOSTS` ni une adresse littérale interne
 *    (bouclage, privée, lien-local) : il ne peut pas faire parler le bridge à un service de cet
 *    ordinateur ou du réseau local ;
 *  - connecteur LOCAL (`LOCAL_TOOL_HOSTS`) : `http:` accepté vers une adresse de bouclage.
 */
export function isAcceptableEndpoint(endpoint: string, connectorUrl: string): boolean {
  const url = parse(endpoint);
  if (!url || url.username !== "" || url.password !== "" || url.hash !== "") return false;
  const connector = parse(connectorUrl);
  if (!connector) return false;
  if (!isLocalHost(connector.hostname)) {
    return url.protocol === "https:" && !isLocalHost(url.hostname) && !isInternalHost(url.hostname);
  }
  if (url.protocol === "https:") return true;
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
