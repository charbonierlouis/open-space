import { ConnectionPromptStore } from "../infrastructure/connection-prompt-store";

/** Mémoire de session d'onglet de la proposition de connexion (pour la coque de la page). */
export function createConnectionPromptStore(): ConnectionPromptStore {
  return new ConnectionPromptStore();
}
