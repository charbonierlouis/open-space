import { describe, expect, it } from "vitest";
import { LocalStoragePairingStore, type StorageLike } from "./local-storage-pairing-store";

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

describe("LocalStoragePairingStore", () => {
  it("sans rien d'enregistré : token vide, port inconnu", () => {
    expect(new LocalStoragePairingStore(new MemoryStorage()).load()).toEqual({
      token: "",
      port: null,
    });
  });

  it("restitue ce qui a été enregistré, sous les clés historiques", () => {
    const storage = new MemoryStorage();
    new LocalStoragePairingStore(storage).save({ token: "tok", port: 4400 });
    expect(storage.data.get("open-space:bridge-token")).toBe("tok");
    expect(storage.data.get("open-space:bridge-port")).toBe("4400");
    expect(new LocalStoragePairingStore(storage).load()).toEqual({ token: "tok", port: 4400 });
  });

  it("ignore un port enregistré invalide", () => {
    const storage = new MemoryStorage();
    storage.setItem("open-space:bridge-port", "99999");
    storage.setItem("open-space:bridge-token", "tok");
    expect(new LocalStoragePairingStore(storage).load()).toEqual({ token: "tok", port: null });
  });

  it("forgetToken efface le token et garde le port", () => {
    const storage = new MemoryStorage();
    const store = new LocalStoragePairingStore(storage);
    store.save({ token: "tok", port: 4400 });
    store.forgetToken();
    expect(store.load()).toEqual({ token: "", port: 4400 });
  });

  it("tolère un stockage indisponible", () => {
    const store = new LocalStoragePairingStore(broken);
    expect(store.load()).toEqual({ token: "", port: null });
    expect(() => store.save({ token: "tok", port: 4317 })).not.toThrow();
    expect(() => store.forgetToken()).not.toThrow();
  });

  it("tolère l'absence de localStorage", () => {
    const store = new LocalStoragePairingStore(() => {
      throw new Error("localStorage inaccessible");
    });
    expect(store.load()).toEqual({ token: "", port: null });
  });
});
