import type { ClaudeConnectorScope } from "@open-space/shared/domain";

/**
 * Portées dont un connecteur peut être « autorisé automatiquement » (#296). Un connecteur `managed`
 * est posé par l'administrateur de la machine : il n'est jamais autorisé d'office.
 */
export type TrustableConnectorScope = Exclude<ClaudeConnectorScope, "managed">;

export function isTrustableScope(scope: string | undefined): scope is TrustableConnectorScope {
  return scope === "user" || scope === "claudeai";
}

/**
 * Connecteur autorisé automatiquement : la portée (`source`), le nom brut de la configuration et
 * l'empreinte de sa configuration (transport + adresse ou commande, jamais un secret). Un connecteur
 * dont la source, le nom ou l'empreinte diffère n'est pas ce connecteur-là.
 */
export interface TrustedConnector {
  source: TrustableConnectorScope;
  name: string;
  fingerprint: string;
}
