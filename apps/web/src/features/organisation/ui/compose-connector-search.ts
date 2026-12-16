import type { ConnectorSearchApi } from "../application/connector-search-api";
import { HttpConnectorSearchApi } from "../infrastructure/http-connector-search-api";
import { browserFetch } from "./browser-fetch";

/**
 * Racine de composition de « Chercher un connecteur » (#195) : le client HTTP de
 * `GET /api/connector-registry`, sur le `fetch` du navigateur (la perte de session est signalée comme
 * pour toutes les routes).
 */
export function composeConnectorSearch(): ConnectorSearchApi {
  return new HttpConnectorSearchApi(browserFetch);
}
