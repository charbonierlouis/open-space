import type { BrowserPolicy } from "./browser-policy";

/** Nom d'hôte en minuscules, sans point final (`Example.COM.` → `example.com`). */
function normalizeHost(host: string): string {
  return host.toLowerCase().replace(/\.+$/, "");
}

/**
 * Le domaine est-il autorisé sans demande ? Sans liste : aucune restriction. Liste vide : jamais.
 * Une entrée couvre son domaine et ses sous-domaines (`example.com` couvre `shop.example.com`, pas
 * `badexample.com`).
 */
export function isDomainAllowed(policy: BrowserPolicy, hostname: string): boolean {
  const { allowedDomains } = policy;
  if (allowedDomains === undefined) return true;
  const host = normalizeHost(hostname);
  if (host === "") return false;
  return allowedDomains.some((entry) => {
    const allowed = normalizeHost(entry);
    return host === allowed || host.endsWith(`.${allowed}`);
  });
}
