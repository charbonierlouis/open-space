import { describe, expect, it } from "vitest";
import { LocalDismissalStore } from "./local-dismissal-store";

const memory = (initial?: string) => {
  let value = initial ?? null;
  return {
    getItem: () => value,
    setItem: (_key: string, next: string) => {
      value = next;
    },
    get value() {
      return value;
    },
  };
};

describe("LocalDismissalStore", () => {
  it("enregistre puis relit les « Compris » par fenêtre", () => {
    const storage = memory();
    const store = new LocalDismissalStore(() => storage);
    store.save({
      session: { level: "near_limit", resetsAt: 5 },
      week: { level: "near_limit", resetsAt: null },
    });
    expect(new LocalDismissalStore(() => storage).load()).toEqual({
      session: { level: "near_limit", resetsAt: 5 },
      week: { level: "near_limit", resetsAt: null },
    });
  });

  it("contenu absent, illisible ou mal formé : rien d'acquitté", () => {
    expect(new LocalDismissalStore(() => memory()).load()).toEqual({});
    expect(new LocalDismissalStore(() => memory("{pas du json")).load()).toEqual({});
    expect(new LocalDismissalStore(() => memory("[1]")).load()).toEqual({});
    expect(
      new LocalDismissalStore(() => memory('{"session":{"level":"énorme","resetsAt":1}}')).load(),
    ).toEqual({});
  });

  it("stockage refusé : ni lecture ni écriture ne lèvent d'exception", () => {
    const broken = {
      getItem: () => {
        throw new Error("refusé");
      },
      setItem: () => {
        throw new Error("plein");
      },
    };
    const store = new LocalDismissalStore(() => broken);
    expect(store.load()).toEqual({});
    expect(() => store.save({})).not.toThrow();
  });
});
