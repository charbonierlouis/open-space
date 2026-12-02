import { describe, expect, it } from "vitest";
import { LocalWelcomeMemory } from "./local-welcome-memory";

function storage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

describe("LocalWelcomeMemory : annonces faites, par entreprise, sur cet appareil", () => {
  it("retient l'annonce d'une entreprise sans toucher aux autres", () => {
    const store = storage();
    const memory = new LocalWelcomeMemory(store);
    expect(memory.wasAnnounced("c1")).toBe(false);
    memory.markAnnounced("c1");
    expect(memory.wasAnnounced("c1")).toBe(true);
    expect(memory.wasAnnounced("c2")).toBe(false);
  });

  it("survit à un rechargement : une nouvelle instance relit le stockage", () => {
    const store = storage();
    new LocalWelcomeMemory(store).markAnnounced("c1");
    expect(new LocalWelcomeMemory(store).wasAnnounced("c1")).toBe(true);
  });

  it("retient aussi les annonces de plusieurs entreprises", () => {
    const store = storage();
    const memory = new LocalWelcomeMemory(store);
    memory.markAnnounced("c1");
    memory.markAnnounced("c2");
    expect(new LocalWelcomeMemory(store).wasAnnounced("c1")).toBe(true);
    expect(new LocalWelcomeMemory(store).wasAnnounced("c2")).toBe(true);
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
    const memory = new LocalWelcomeMemory(broken);
    expect(memory.wasAnnounced("c1")).toBe(false);
    memory.markAnnounced("c1");
    expect(memory.wasAnnounced("c1")).toBe(true);

    const corrupt = storage();
    corrupt.data.set("open-space:welcome-announced", "{pas du json");
    expect(new LocalWelcomeMemory(corrupt).wasAnnounced("c1")).toBe(false);
    corrupt.data.set("open-space:welcome-announced", '{"a":1}');
    expect(new LocalWelcomeMemory(corrupt).wasAnnounced("c1")).toBe(false);
  });
});
