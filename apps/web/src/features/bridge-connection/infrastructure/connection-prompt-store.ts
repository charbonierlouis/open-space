import type { StorageLike } from "./browser-pairing-store";

const KEY = "open-space:connection-prompted";

/**
 * Mémorise, pour la session de l'onglet (`sessionStorage`), que la fenêtre de connexion a déjà été
 * proposée au premier lancement : elle ne se rouvre pas après fermeture ni après un rechargement.
 * Toute erreur du stockage est ignorée (lecture : « pas encore proposée »).
 */
export class ConnectionPromptStore {
  private readonly storage: () => StorageLike;

  constructor(storage: StorageLike | (() => StorageLike) = () => sessionStorage) {
    this.storage = typeof storage === "function" ? storage : () => storage;
  }

  wasPrompted(): boolean {
    try {
      return this.storage().getItem(KEY) === "1";
    } catch {
      return false;
    }
  }

  markPrompted(): void {
    try {
      this.storage().setItem(KEY, "1");
    } catch {
      // ignoré
    }
  }
}
