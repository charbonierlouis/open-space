import type { AmbiancePreference } from "../application/ambiance-setting";

/** Sous-ensemble de `localStorage` utilisé ici. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const KEY = "open-space:ambiance-animations";
const OFF = "off";
const ON = "on";

/**
 * Adapter de `AmbiancePreference` sur `localStorage`. Lecture tolérante : valeur absente, illisible ou
 * stockage indisponible = activé ; si l'écriture échoue, le choix tient pour la durée de la page.
 */
export class LocalAmbiancePreference implements AmbiancePreference {
  private inMemory: boolean | null = null;

  constructor(private readonly storage: StorageLike | (() => StorageLike) = () => localStorage) {}

  read(): boolean {
    if (this.inMemory !== null) return this.inMemory;
    try {
      return this.store().getItem(KEY) !== OFF;
    } catch {
      return true;
    }
  }

  write(enabled: boolean): void {
    this.inMemory = enabled;
    try {
      this.store().setItem(KEY, enabled ? ON : OFF);
    } catch {
      // ignoré : la mémoire de l'instance suffit
    }
  }

  private store(): StorageLike {
    return typeof this.storage === "function" ? this.storage() : this.storage;
  }
}
