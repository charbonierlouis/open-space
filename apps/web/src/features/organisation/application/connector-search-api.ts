import type { ConnectorSuggestion } from "../domain/connector-registry";

export type ConnectorSearchOutcome =
  | { readonly status: "ok"; readonly suggestions: readonly ConnectorSuggestion[] }
  /** Registre injoignable, réponse illisible, session perdue ou trop de requêtes : « collez l'adresse ». */
  | { readonly status: "unavailable" };

/**
 * Port sortant du navigateur (#195) : chercher un connecteur dans le registre officiel MCP
 * (`GET /api/connector-registry`). Le navigateur n'appelle jamais le registre directement.
 */
export interface ConnectorSearchApi {
  search(query: string): Promise<ConnectorSearchOutcome>;
}
