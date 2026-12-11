import { describe, expect, it } from "vitest";
import { LocalExchangeMemory } from "./local-exchange-memory";

function storage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

describe("LocalExchangeMemory : messages abandonnés ou en échec, partagés entre onglets", () => {
  it("retient un message sans toucher aux autres", () => {
    const memory = new LocalExchangeMemory(storage());
    expect(memory.wasGivenUp("m1")).toBe(false);
    memory.giveUp("m1");
    expect(memory.wasGivenUp("m1")).toBe(true);
    expect(memory.wasGivenUp("m2")).toBe(false);
  });

  it("une autre instance (autre onglet, rechargement) relit le stockage", () => {
    const store = storage();
    new LocalExchangeMemory(store).giveUp("m1");
    expect(new LocalExchangeMemory(store).wasGivenUp("m1")).toBe(true);
  });

  it("ne garde que les identifiants récents (le stockage ne grossit pas)", () => {
    const store = storage();
    const memory = new LocalExchangeMemory(store);
    for (let i = 0; i < 80; i += 1) memory.giveUp(`m${i}`);
    const fresh = new LocalExchangeMemory(store);
    expect(fresh.wasGivenUp("m79")).toBe(true);
    expect(fresh.wasGivenUp("m0")).toBe(false);
  });

  it("tolère un stockage indisponible ou corrompu (repli en mémoire, sans exception)", () => {
    const broken = {
      getItem: () => {
        throw new Error("interdit");
      },
      setItem: () => {
        throw new Error("plein");
      },
    };
    const memory = new LocalExchangeMemory(broken);
    expect(memory.wasGivenUp("m1")).toBe(false);
    memory.giveUp("m1");
    expect(memory.wasGivenUp("m1")).toBe(true);
    const corrupt = storage();
    corrupt.data.set("open-space:ceo-chat:given-up", "{pas du json");
    expect(new LocalExchangeMemory(corrupt).wasGivenUp("m1")).toBe(false);
  });
});
