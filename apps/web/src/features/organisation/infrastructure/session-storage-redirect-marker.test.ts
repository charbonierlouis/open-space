import { describe, expect, it } from "vitest";
import { SessionStorageRedirectMarker } from "./session-storage-redirect-marker";

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

describe("SessionStorageRedirectMarker", () => {
  it("pose, relit (même depuis une autre instance) et efface le marqueur", () => {
    const storage = memoryStorage();
    const marker = new SessionStorageRedirectMarker(storage);
    expect(marker.has()).toBe(false);
    marker.set();
    expect(new SessionStorageRedirectMarker(storage).has()).toBe(true);
    marker.clear();
    expect(new SessionStorageRedirectMarker(storage).has()).toBe(false);
  });

  it("stockage qui lève : repli en mémoire, sans exception", () => {
    const broken = () => {
      throw new Error("indisponible");
    };
    const marker = new SessionStorageRedirectMarker({
      getItem: broken,
      setItem: broken,
      removeItem: broken,
    });
    expect(marker.has()).toBe(false);
    marker.set();
    expect(marker.has()).toBe(true);
    marker.clear();
    expect(marker.has()).toBe(false);
  });
});
