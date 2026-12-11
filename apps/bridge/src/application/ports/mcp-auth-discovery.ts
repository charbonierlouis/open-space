import type { AuthorizationServerMetadata } from "../../domain/tools/oauth/authorization-server-metadata";

/** Le connecteur exige OAuth, et ses métadonnées sont conformes (https, S256…). */
export interface DiscoveredAuthorization {
  kind: "oauth";
  /** Ressource confirmée par les métadonnées (RFC 9728) : l'URL du connecteur. */
  resource: string;
  authorizationServer: AuthorizationServerMetadata;
  /** Portées à demander (annoncées par le connecteur), séparées par une espace. */
  scope?: string;
}

/**
 * Ce que l'interrogation du connecteur apprend :
 *  - `none` : pas d'OAuth détecté (pas de 401, pas de métadonnées, serveur muet) ;
 *  - `unsupported` : OAuth annoncé mais métadonnées refusées (hors https, `S256` absent…) ;
 *  - `oauth` : serveur d'autorisation retenu.
 */
export type AuthDiscovery = DiscoveredAuthorization | { kind: "none" } | { kind: "unsupported" };

/**
 * Découverte OAuth d'un connecteur distant (spécification d'autorisation MCP) : requête SANS en-tête
 * ni cookie, bornée (délai, taille, aucune redirection hors https ni hors de l'hôte). Lève si le
 * connecteur est injoignable : l'appelant retombe alors sur la demande de clé.
 */
export interface McpAuthDiscovery {
  discover(
    connector: { url: string; transport: "http" | "sse" },
    signal: AbortSignal,
  ): Promise<AuthDiscovery>;

  /**
   * Instruit un défi `401` déjà reçu (#192), sans renvoyer de requête au connecteur : lit les
   * métadonnées de ressource protégée (RFC 9728, adresse du défi `challenge` puis emplacement bien
   * connu), puis celles du serveur d'autorisation (RFC 8414). `challenge` : en-tête
   * `WWW-Authenticate`, s'il y en avait un.
   */
  discoverFromChallenge(
    connectorUrl: string,
    challenge: string | undefined,
    signal: AbortSignal,
  ): Promise<AuthDiscovery>;
}
