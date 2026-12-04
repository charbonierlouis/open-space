import { isDomainAllowed } from "./allowed-domains";
import type { BrowserPolicy } from "./browser-policy";

/**
 * Filet des navigations de premier niveau (adapter du navigateur) : seules les adresses `http(s):`
 * passent, vers un domaine de la liste autorisée ou un hôte que l'utilisateur ou la politique a déjà
 * validé (`approvedHosts`, hôtes exacts en minuscules). Toute autre navigation, par exemple celle
 * qu'une page déclenche d'elle-même vers un domaine hors liste, est refusée.
 */
export function isNavigationAllowed(
  policy: BrowserPolicy,
  approvedHosts: ReadonlySet<string>,
  rawUrl: string,
): boolean {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  return isDomainAllowed(policy, host) || approvedHosts.has(host);
}
