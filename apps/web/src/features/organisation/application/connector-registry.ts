import type { RegistryEntry } from "../domain/connector-registry";

/** Réponse du registre : ses entrées (dernière version active), ou « indisponible ». */
export type RegistryAnswer =
  | { readonly status: "ok"; readonly entries: readonly RegistryEntry[] }
  | { readonly status: "unavailable" };

/**
 * Port sortant (#195) : le registre officiel MCP, interrogé par son nom de service. L'adapter est
 * côté serveur (délai, taille bornée, cache court) et recopie les champs utiles : jamais d'objet brut
 * du registre. « Aucun résultat » (`ok` sans entrée) n'est pas « indisponible ».
 */
export interface ConnectorRegistry {
  search(query: string): Promise<RegistryAnswer>;
}
