import type { PairingStore } from "../application/ports";
import { isValidPort, type Pairing, type SavedPairing } from "../domain/pairing";

const TOKEN_KEY = "open-space:bridge-token";
const PORT_KEY = "open-space:bridge-port";

/** Sous-ensemble de l'API `Storage` du navigateur. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * Appairage dans `localStorage` (puis `sessionStorage` avec #21). Toute erreur du stockage
 * (navigation privée, politique du navigateur) est ignorée : l'appairage reste valable pour la session.
 * `storage` est résolu à chaque accès : `localStorage` n'existe pas au rendu serveur.
 */
export class LocalStoragePairingStore implements PairingStore {
  private readonly resolve: () => StorageLike;

  constructor(storage: StorageLike | (() => StorageLike) = () => localStorage) {
    this.resolve = typeof storage === "function" ? storage : () => storage;
  }

  load(): SavedPairing {
    try {
      const storage = this.resolve();
      const saved = Number(storage.getItem(PORT_KEY));
      return {
        token: storage.getItem(TOKEN_KEY) ?? "",
        port: isValidPort(saved) ? saved : null,
      };
    } catch {
      return { token: "", port: null };
    }
  }

  save({ token, port }: Pairing): void {
    try {
      const storage = this.resolve();
      storage.setItem(TOKEN_KEY, token);
      storage.setItem(PORT_KEY, String(port));
    } catch {
      // ignoré
    }
  }

  forgetToken(): void {
    try {
      this.resolve().removeItem(TOKEN_KEY);
    } catch {
      // ignoré
    }
  }
}
