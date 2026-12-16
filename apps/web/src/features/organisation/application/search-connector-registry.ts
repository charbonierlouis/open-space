import { suggestionsFromRegistry, type ConnectorSuggestion } from "../domain/connector-registry";
import type { ConnectorRegistry } from "./connector-registry";

/** Longueurs de la requête (une requête hors bornes n'appelle pas le registre). */
export const MIN_REGISTRY_QUERY_LENGTH = 2;
export const MAX_REGISTRY_QUERY_LENGTH = 80;

export type ConnectorSearchResult =
  | { readonly status: "ok"; readonly suggestions: readonly ConnectorSuggestion[] }
  | { readonly status: "unavailable" };

/**
 * Cas d'usage (#195) : chercher un connecteur par son nom dans le registre officiel. Les entrées du
 * registre (donnée non fiable) passent par les règles du domaine : seules celles qui respectent les
 * règles des outils deviennent des suggestions.
 */
export class SearchConnectorRegistry {
  constructor(private readonly registry: ConnectorRegistry) {}

  async execute(rawQuery: string): Promise<ConnectorSearchResult> {
    const query = rawQuery.replace(/\s+/g, " ").trim();
    if (query.length < MIN_REGISTRY_QUERY_LENGTH || query.length > MAX_REGISTRY_QUERY_LENGTH) {
      return { status: "ok", suggestions: [] };
    }
    try {
      const answer = await this.registry.search(query);
      if (answer.status === "unavailable") return { status: "unavailable" };
      return { status: "ok", suggestions: suggestionsFromRegistry(answer.entries) };
    } catch {
      return { status: "unavailable" };
    }
  }
}
