import { describe, expect, it } from "vitest";
import { createLazyDatabase } from "./client";

const URL = "postgres://utilisateur:motdepasse@localhost:5432/base";

describe("client de base de données paresseux", () => {
  it("ne lit pas DATABASE_URL tant qu'on ne demande pas la base", () => {
    const reads: string[] = [];
    const env = new Proxy({} as Record<string, string | undefined>, {
      get: (_target, key) => {
        reads.push(String(key));
        return undefined;
      },
    });
    createLazyDatabase(env, {});
    expect(reads).toEqual([]);
  });

  it("lève une erreur explicite (sans valeur) si DATABASE_URL est absente", () => {
    const database = createLazyDatabase({}, {});
    expect(() => database()).toThrow(/DATABASE_URL/);
  });

  it("crée le pool au premier appel puis réutilise le même", () => {
    const database = createLazyDatabase({ DATABASE_URL: URL }, {});
    expect(database()).toBe(database());
  });

  it("partage l'instance via le conteneur fourni (rechargement à chaud)", () => {
    const holder = {};
    const first = createLazyDatabase({ DATABASE_URL: URL }, holder)();
    expect(createLazyDatabase({ DATABASE_URL: URL }, holder)()).toBe(first);
  });
});
