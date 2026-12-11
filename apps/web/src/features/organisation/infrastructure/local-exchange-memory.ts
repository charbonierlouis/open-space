import type { Id } from "@open-space/shared/domain";
import type { ExchangeMemory } from "../application/exchange-memory";

/** Sous-ensemble de `localStorage` utilisé ici. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const KEY = "open-space:ceo-chat:given-up";
/** Seuls les identifiants récents comptent : un message ancien n'est plus le dernier de la discussion. */
const MAX_REMEMBERED = 50;

/**
 * Adapter d'`ExchangeMemory` sur `localStorage` (partagé entre les onglets) : uniquement des
 * identifiants de messages, aucune donnée sensible. Toute erreur du stockage est ignorée ; la mémoire
 * de l'instance sert alors de repli.
 */
export class LocalExchangeMemory implements ExchangeMemory {
  private readonly inMemory = new Set<Id>();

  constructor(private readonly storage: StorageLike | (() => StorageLike) = () => localStorage) {}

  wasGivenUp(messageId: Id): boolean {
    return this.inMemory.has(messageId) || this.read().includes(messageId);
  }

  giveUp(messageId: Id): void {
    this.inMemory.add(messageId);
    try {
      const ids = [...this.read().filter((id) => id !== messageId), messageId];
      this.store().setItem(KEY, JSON.stringify(ids.slice(-MAX_REMEMBERED)));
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
