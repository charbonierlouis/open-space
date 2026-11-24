import { describe, expect, it } from "vitest";
import { computeBackoff } from "./backoff";

describe("computeBackoff", () => {
  it("croît exponentiellement (sans jitter à random=1)", () => {
    expect([0, 1, 2, 3].map((n) => computeBackoff(n, () => 1))).toEqual([
      1_000, 2_000, 4_000, 8_000,
    ]);
  });

  it("est plafonné à 30 s", () => {
    expect(computeBackoff(50, () => 1)).toBe(30_000);
    expect(computeBackoff(1_000, () => 1)).toBe(30_000);
  });

  it("jitter borné entre 50 % et 100 % du délai", () => {
    expect(computeBackoff(2, () => 0)).toBe(2_000);
    expect(computeBackoff(2, () => 0.999999)).toBeLessThanOrEqual(4_000);
    for (let i = 0; i <= 20; i++) {
      const value = computeBackoff(3, () => i / 20);
      expect(value).toBeGreaterThanOrEqual(4_000);
      expect(value).toBeLessThanOrEqual(8_000);
    }
  });

  it("tolère une tentative négative", () => {
    expect(computeBackoff(-3, () => 1)).toBe(1_000);
  });

  it("accepte un délai de base et un plafond personnalisés", () => {
    expect(computeBackoff(2, () => 1, 100, 250)).toBe(250);
    expect(computeBackoff(1, () => 1, 100, 250)).toBe(200);
  });
});
