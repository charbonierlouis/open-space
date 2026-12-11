import { isInternalHost, isLocalHost } from "../network-address";
import { validateRemoteToolUrl } from "../tool-ref";

export type ProbeAddressCheck =
  { ok: true; url: string } | { ok: false; outcome: "invalid" | "forbidden_address" };

/**
 * Adresse à sonder, jugée AVANT toute requête :
 *  - règles partagées des connecteurs distants (`https:`, ou `http:` vers cet ordinateur seulement ;
 *    ni identifiants, ni fragment, ni paramètre nommé comme un secret) : sinon `invalid` ;
 *  - hôte hors `LOCAL_TOOL_HOSTS` en adresse littérale de bouclage, privée ou lien-local :
 *    `forbidden_address` (limite assumée : un nom DNS qui résout vers une adresse privée n'est pas
 *    détecté).
 */
export function checkProbeAddress(raw: string): ProbeAddressCheck {
  const checked = validateRemoteToolUrl(raw);
  if (!checked.ok) return { ok: false, outcome: "invalid" };
  const { hostname } = new URL(checked.url);
  if (!isLocalHost(hostname) && isInternalHost(hostname)) {
    return { ok: false, outcome: "forbidden_address" };
  }
  return { ok: true, url: checked.url };
}
