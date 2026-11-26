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

type StorageSource = StorageLike | (() => StorageLike);

const resolver = (source: StorageSource) => (typeof source === "function" ? source : () => source);

/**
 * Appairage dans le stockage du navigateur : le token (secret) va en `sessionStorage`, propre à
 * chaque onglet : un nouvel onglet doit le recoller (seule la duplication d'onglet le recopie) et il
 * disparaît à la fermeture de l'onglet, sauf restauration de session du navigateur. Un script
 * malveillant ne peut ainsi pas le récupérer durablement ;
 * le port (non secret) reste en `localStorage`. L'ancien token persistant de `localStorage`
 * (avant #21) est supprimé, jamais recopié. Toute erreur du stockage (navigation privée, politique
 * du navigateur) est ignorée : l'appairage reste valable pour la session. Les stockages sont
 * résolus à chaque accès : ils n'existent pas au rendu serveur.
 */
export class BrowserPairingStore implements PairingStore {
  private readonly session: () => StorageLike;
  private readonly local: () => StorageLike;

  constructor(
    session: StorageSource = () => sessionStorage,
    local: StorageSource = () => localStorage,
  ) {
    this.session = resolver(session);
    this.local = resolver(local);
  }

  load(): SavedPairing {
    this.purgeLegacyToken();
    return { token: this.readToken(), port: this.readPort() };
  }

  save({ token, port }: Pairing): void {
    this.attempt(() => this.session().setItem(TOKEN_KEY, token));
    this.attempt(() => this.local().setItem(PORT_KEY, String(port)));
  }

  savePort(port: number): void {
    this.attempt(() => this.local().setItem(PORT_KEY, String(port)));
  }

  forgetToken(): void {
    this.attempt(() => this.session().removeItem(TOKEN_KEY));
    this.purgeLegacyToken();
  }

  private readToken(): string {
    try {
      return this.session().getItem(TOKEN_KEY) ?? "";
    } catch {
      return "";
    }
  }

  private readPort(): number | null {
    try {
      const saved = Number(this.local().getItem(PORT_KEY));
      return isValidPort(saved) ? saved : null;
    } catch {
      return null;
    }
  }

  private purgeLegacyToken(): void {
    this.attempt(() => this.local().removeItem(TOKEN_KEY));
  }

  private attempt(action: () => void): void {
    try {
      action();
    } catch {
      // ignoré
    }
  }
}
