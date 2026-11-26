import { describe, expect, it } from "vitest";
import { BrowserPairingStore, type StorageLike } from "./browser-pairing-store";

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

const make = (session = new MemoryStorage(), local = new MemoryStorage()) => ({
  session,
  local,
  store: new BrowserPairingStore(session, local),
});

describe("BrowserPairingStore", () => {
  it("sans rien d'enregistré : token vide, port inconnu", () => {
    expect(make().store.load()).toEqual({ token: "", port: null });
  });

  it("garde le token en sessionStorage et le port en localStorage", () => {
    const { store, session, local } = make();
    store.save({ token: "tok", port: 4400 });
    expect(session.data.get("open-space:bridge-token")).toBe("tok");
    expect(session.data.has("open-space:bridge-port")).toBe(false);
    expect(local.data.get("open-space:bridge-port")).toBe("4400");
    expect(local.data.has("open-space:bridge-token")).toBe(false);
    expect(store.load()).toEqual({ token: "tok", port: 4400 });
  });

  it("nouvelle session de navigateur : token absent, port conservé", () => {
    const { local } = make();
    local.setItem("open-space:bridge-port", "4400");
    expect(make(new MemoryStorage(), local).store.load()).toEqual({ token: "", port: 4400 });
  });

  it("supprime l'ancien token persistant de localStorage sans le recopier", () => {
    const { store, session, local } = make();
    local.setItem("open-space:bridge-token", "ancien");
    expect(store.load()).toEqual({ token: "", port: null });
    expect(local.data.has("open-space:bridge-token")).toBe(false);
    expect(session.data.has("open-space:bridge-token")).toBe(false);
  });

  it("ignore un port enregistré invalide", () => {
    const { store, session, local } = make();
    local.setItem("open-space:bridge-port", "99999");
    session.setItem("open-space:bridge-token", "tok");
    expect(store.load()).toEqual({ token: "tok", port: null });
  });

  it("forgetToken efface le token (même ancien) et garde le port", () => {
    const { store, local } = make();
    store.save({ token: "tok", port: 4400 });
    local.setItem("open-space:bridge-token", "ancien");
    store.forgetToken();
    expect(store.load()).toEqual({ token: "", port: 4400 });
    expect(local.data.has("open-space:bridge-token")).toBe(false);
  });

  it("tolère un stockage indisponible", () => {
    const store = new BrowserPairingStore(broken, broken);
    expect(store.load()).toEqual({ token: "", port: null });
    expect(() => store.save({ token: "tok", port: 4317 })).not.toThrow();
    expect(() => store.forgetToken()).not.toThrow();
  });

  it("tolère l'absence de sessionStorage / localStorage", () => {
    const absent = () => {
      throw new Error("stockage inaccessible");
    };
    const store = new BrowserPairingStore(absent, absent);
    expect(store.load()).toEqual({ token: "", port: null });
  });

  it("un localStorage indisponible n'empêche pas de lire le token de session", () => {
    const session = new MemoryStorage();
    session.setItem("open-space:bridge-token", "tok");
    expect(new BrowserPairingStore(session, broken).load()).toEqual({ token: "tok", port: null });
  });
});

describe("BrowserPairingStore.savePort", () => {
  it("enregistre le port seul en localStorage, sans toucher au token", () => {
    const { store, session, local } = make();
    store.savePort(4500);
    expect(local.data.get("open-space:bridge-port")).toBe("4500");
    expect(session.data.size).toBe(0);
    expect(store.load()).toEqual({ token: "", port: 4500 });
  });

  it("survit à un stockage indisponible", () => {
    expect(() => new BrowserPairingStore(broken, broken).savePort(4500)).not.toThrow();
  });
});
