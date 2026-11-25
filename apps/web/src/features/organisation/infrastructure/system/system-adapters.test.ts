import { describe, expect, it } from "vitest";
import { CryptoIdGenerator } from "./crypto-id-generator";
import { SystemClock } from "./system-clock";

describe("CryptoIdGenerator", () => {
  it("produit des UUID v4 distincts", () => {
    const ids = new CryptoIdGenerator();
    const generated = new Set([ids.newId(), ids.newId(), ids.newId()]);
    expect(generated.size).toBe(3);
    for (const id of generated) {
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    }
  });
});

describe("SystemClock", () => {
  it("renvoie l'instant courant en millisecondes", () => {
    const before = Date.now();
    const now = new SystemClock().now();
    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(Date.now());
  });
});
