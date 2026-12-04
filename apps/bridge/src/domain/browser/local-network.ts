/** Nom d'hôte en minuscules, sans crochets IPv6 ni point final. */
export function bareHost(host: string): string {
  return host
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.+$/, "");
}

function parseIpv4(host: string): [number, number, number, number] | undefined {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!match) return undefined;
  const parts = match.slice(1).map(Number);
  if (parts.some((part) => part > 255)) return undefined;
  return [parts[0]!, parts[1]!, parts[2]!, parts[3]!];
}

/** Adresse IPv4 du motif `::ffff:a.b.c.d` ou `::ffff:hhhh:hhhh` (IPv4 inscrite en IPv6). */
function mappedIpv4(host: string): [number, number, number, number] | undefined {
  const dotted = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(host);
  if (dotted) return parseIpv4(dotted[1]!);
  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
  if (!hex) return undefined;
  const high = parseInt(hex[1]!, 16);
  const low = parseInt(hex[2]!, 16);
  return [high >> 8, high & 255, low >> 8, low & 255];
}

function isPrivateIpv4([a, b]: readonly number[]): boolean {
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b! >= 16 && b! <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b! >= 64 && b! <= 127)
  );
}

/** Adresse IPv6 littérale (contient `:`) locale : bouclage, non spécifiée, lien-local, ULA. */
function isLocalIpv6(host: string): boolean {
  if (host === "::1" || host === "::") return true;
  const mapped = mappedIpv4(host);
  if (mapped) return isPrivateIpv4(mapped);
  const first = parseInt(host.split(":")[0] || "0", 16);
  if (Number.isNaN(first)) return false;
  // fe80::/10 (lien-local) et fc00::/7 (ULA).
  return (first & 0xffc0) === 0xfe80 || (first & 0xfe00) === 0xfc00;
}

/** Le nom est-il une adresse IP littérale (IPv4 ou IPv6) ? Elle n'a pas de sous-domaine. */
export function isIpLiteral(host: string): boolean {
  const bare = bareHost(host);
  return bare.includes(":") || parseIpv4(bare) !== undefined;
}

/**
 * L'hôte désigne-t-il la machine ou le réseau local (boucle locale, adresses privées RFC 1918,
 * lien-local, `localhost`, `.local`, ULA) ? Une page d'un tel hôte atteint des services que
 * l'utilisateur n'a pas exposés au web : l'agent n'y va qu'avec son accord.
 */
export function isLocalNetworkHost(rawHost: string): boolean {
  const host = bareHost(rawHost);
  if (host === "") return false;
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return true;
  if (host.includes(":")) return isLocalIpv6(host);
  const ipv4 = parseIpv4(host);
  return ipv4 !== undefined && isPrivateIpv4(ipv4);
}
