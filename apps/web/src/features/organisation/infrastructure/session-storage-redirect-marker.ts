import type { RedirectMarker } from "../application/ports";

/** Sous-ensemble de `sessionStorage` utilisé ici. */
export interface SessionStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const KEY = "open-space:signin-redirect";

/**
 * Marqueur anti-boucle sur `sessionStorage` (propre à l'onglet). Stockage indisponible : le
 * marqueur est tenu en mémoire pour la durée de la page, jamais d'exception.
 */
export class SessionStorageRedirectMarker implements RedirectMarker {
  private inMemory = false;

  constructor(
    private readonly storage: SessionStorageLike | (() => SessionStorageLike) = () =>
      sessionStorage,
  ) {}

  has(): boolean {
    if (this.inMemory) return true;
    try {
      return this.resolve().getItem(KEY) !== null;
    } catch {
      return false;
    }
  }

  set(): void {
    this.inMemory = true;
    try {
      this.resolve().setItem(KEY, "1");
    } catch {
      // Stockage indisponible : le repli en mémoire suffit.
    }
  }

  clear(): void {
    this.inMemory = false;
    try {
      this.resolve().removeItem(KEY);
    } catch {
      // Rien à effacer.
    }
  }

  private resolve(): SessionStorageLike {
    return typeof this.storage === "function" ? this.storage() : this.storage;
  }
}
