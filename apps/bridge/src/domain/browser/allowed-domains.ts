import type { BrowserPolicy } from "./browser-policy";
import { bareHost, isIpLiteral, isLocalNetworkHost } from "./local-network";

/** Une entrée de la liste couvre-t-elle l'hôte (déjà normalisé) ? */
function entryCovers(entry: string, host: string): boolean {
  const allowed = bareHost(entry);
  if (allowed === "") return false;
  if (host === allowed) return true;
  // Une adresse IP n'a pas de sous-domaines.
  return !isIpLiteral(allowed) && host.endsWith(`.${allowed}`);
}

/**
 * Le domaine est-il autorisé sans demande ? Sans liste : aucune restriction, SAUF pour la machine et
 * le réseau local (boucle locale, adresses privées, `.local`…) : ils exigent une entrée EXPLICITE de
 * la liste. Liste vide : jamais. Une entrée couvre son domaine et ses sous-domaines
 * (`example.com` couvre `shop.example.com`, pas `badexample.com`).
 */
export function isDomainAllowed(policy: BrowserPolicy, hostname: string): boolean {
  const { allowedDomains } = policy;
  const host = bareHost(hostname);
  if (host === "") return false;
  if (allowedDomains === undefined) return !isLocalNetworkHost(host);
  return allowedDomains.some((entry) => entryCovers(entry, host));
}
