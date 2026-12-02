import type { Id } from "@open-space/shared/domain";
import type { WelcomeMemory } from "../application/welcome-memory";

/** Sous-ensemble de `localStorage` utilisé ici. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const KEY = "open-space:welcome-announced";

/**
 * Adapter de `WelcomeMemory` sur `localStorage` : les identifiants d'entreprise dont l'annonce est
 * faite, propres à cet appareil. Toute erreur du stockage (indisponible, plein, contenu corrompu)
 * est ignorée ; l'annonce est alors retenue en mémoire pour la durée de l'instance.
 */
export class LocalWelcomeMemory implements WelcomeMemory {
  private readonly announcedInMemory = new Set<Id>();

  constructor(private readonly storage: StorageLike | (() => StorageLike) = () => localStorage) {}

  wasAnnounced(companyId: Id): boolean {
    return this.announcedInMemory.has(companyId) || this.read().includes(companyId);
  }

  markAnnounced(companyId: Id): void {
    this.announcedInMemory.add(companyId);
    try {
      const announced = new Set([...this.read(), companyId]);
      this.store().setItem(KEY, JSON.stringify([...announced]));
    } catch {
      // ignoré : la mémoire de l'instance suffit
    }
  }

  private store(): StorageLike {
    return typeof this.storage === "function" ? this.storage() : this.storage;
  }

  private read(): string[] {
    try {
      const parsed: unknown = JSON.parse(this.store().getItem(KEY) ?? "[]");
      return Array.isArray(parsed)
        ? parsed.filter((id): id is string => typeof id === "string")
        : [];
    } catch {
      return [];
    }
  }
}
