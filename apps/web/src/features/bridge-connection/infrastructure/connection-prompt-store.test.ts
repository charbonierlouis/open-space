import { describe, expect, it } from "vitest";
import type { StorageLike } from "./browser-pairing-store";
import { createConnectionPromptStore } from "../ui/connection-prompt";
import { ConnectionPromptStore } from "./connection-prompt-store";

class MemoryStorage implements StorageLike {
  readonly data = new Map<string, string>();
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.data.set(key, value);
  }
  removeItem(key: string) {
    this.data.delete(key);
  }
}

const broken: StorageLike = {
  getItem: () => {
    throw new Error("stockage indisponible");
  },
  setItem: () => {
    throw new Error("stockage indisponible");
  },
  removeItem: () => {
    throw new Error("stockage indisponible");
  },
};

describe("ConnectionPromptStore (fenêtre de connexion déjà proposée dans cet onglet)", () => {
  it("n'a rien proposé au départ", () => {
    expect(new ConnectionPromptStore(new MemoryStorage()).wasPrompted()).toBe(false);
  });

  it("se souvient de la proposition dans la session de l'onglet", () => {
    const storage = new MemoryStorage();
    new ConnectionPromptStore(storage).markPrompted();
    expect(new ConnectionPromptStore(storage).wasPrompted()).toBe(true);
  });

  it("ignore un stockage indisponible (lecture : non proposé, écriture : sans erreur)", () => {
    const store = new ConnectionPromptStore(broken);
    expect(store.wasPrompted()).toBe(false);
    expect(() => store.markPrompted()).not.toThrow();
  });

  it("se souvient en mémoire quand le stockage est indisponible (pas de réouverture à chaque rendu)", () => {
    const store = new ConnectionPromptStore(broken);
    store.markPrompted();
    expect(store.wasPrompted()).toBe(true);
  });

  it("le magasin de la coque est partagé pour la durée de la page", () => {
    expect(createConnectionPromptStore()).toBe(createConnectionPromptStore());
    createConnectionPromptStore().markPrompted();
    expect(createConnectionPromptStore().wasPrompted()).toBe(true);
  });
});
