import { describe, expect, it } from "vitest";
import { createRefCache } from "./ref-cache";

describe("createRefCache : une ressource partagée par clé, libérée au dernier retour", () => {
  const make = () => {
    const created: string[] = [];
    const disposed: string[] = [];
    const cache = createRefCache<string, { key: string }>(
      (key) => {
        created.push(key);
        return { key };
      },
      (value) => disposed.push(value.key),
    );
    return { cache, created, disposed };
  };

  it("crée une fois par clé et rend la même ressource aux demandes suivantes", () => {
    const { cache, created } = make();
    const first = cache.acquire("a");
    expect(cache.acquire("a")).toBe(first);
    expect(created).toEqual(["a"]);
    expect(cache.acquire("b")).not.toBe(first);
    expect(created).toEqual(["a", "b"]);
  });

  it("ne libère la ressource qu'au dernier relâchement", () => {
    const { cache, disposed } = make();
    cache.acquire("a");
    cache.acquire("a");
    cache.release("a");
    expect(disposed).toEqual([]);
    cache.release("a");
    expect(disposed).toEqual(["a"]);
  });

  it("recrée une ressource libérée, et ignore un relâchement en trop", () => {
    const { cache, created, disposed } = make();
    cache.acquire("a");
    cache.release("a");
    cache.release("a");
    expect(disposed).toEqual(["a"]);
    cache.acquire("a");
    expect(created).toEqual(["a", "a"]);
    expect(cache.size()).toBe(1);
  });
});
