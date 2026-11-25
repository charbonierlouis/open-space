import type { StorageLike } from "./browser-pairing-store";

const KEY = "open-space:connection-prompted";

/**
 * Mémorise, pour la session de l'onglet (`sessionStorage`), que la fenêtre de connexion a déjà été
 * proposée au premier lancement : elle ne se rouvre pas après fermeture ni après un rechargement.
 * Toute erreur du stockage est ignorée ; la proposition est alors retenue en mémoire (durée de vie
 * de l'instance) pour ne pas rouvrir la fenêtre à chaque rendu.
 */
export class ConnectionPromptStore {
  private readonly storage: () => StorageLike;
  private promptedInMemory = false;

  constructor(storage: StorageLike | (() => StorageLike) = () => sessionStorage) {
    this.storage = typeof storage === "function" ? storage : () => storage;
  }

  wasPrompted(): boolean {
    if (this.promptedInMemory) return true;
    try {
      return this.storage().getItem(KEY) === "1";
    } catch {
      return false;
    }
  }

  markPrompted(): void {
    this.promptedInMemory = true;
    try {
      this.storage().setItem(KEY, "1");
    } catch {
      // ignoré
    }
  }
}
