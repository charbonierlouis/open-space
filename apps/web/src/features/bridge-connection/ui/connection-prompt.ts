import { ConnectionPromptStore } from "../infrastructure/connection-prompt-store";

let shared: ConnectionPromptStore | null = null;

/**
 * Mémoire de la proposition de connexion (pour la coque de la page) : une seule instance pour la
 * durée de vie de la page, afin que le repli en mémoire survive aux rendus quand `sessionStorage`
 * est indisponible.
 */
export function createConnectionPromptStore(): ConnectionPromptStore {
  shared ??= new ConnectionPromptStore();
  return shared;
}
