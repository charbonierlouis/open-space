import type {
  TrustableConnectorScope,
  TrustedConnector,
} from "../../domain/connectors/connector-trust";

/**
 * Connecteurs « autorisés automatiquement » (#296) : liste locale, jamais écrite sur ordre du web.
 * Une lecture ne lève jamais ; un registre illisible n'autorise rien.
 */
export interface ConnectorTrustRegistry {
  /** Ce connecteur (portée, nom brut ET empreinte) est-il autorisé ? */
  isTrusted(connector: TrustedConnector): boolean;
  /** Autorise ce connecteur (remplace l'empreinte précédente). Peut lever (disque). */
  trust(connector: TrustedConnector): void;
  /** Retire l'autorisation de ce nom, quelle que soit l'empreinte. Peut lever (disque). */
  forget(source: TrustableConnectorScope, name: string): void;
  /** Toutes les autorisations en vigueur. */
  list(): readonly TrustedConnector[];
}
