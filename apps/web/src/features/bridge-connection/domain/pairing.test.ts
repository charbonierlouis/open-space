import { describe, expect, it } from "vitest";
import { MAX_TOKEN_LENGTH, createPairing, isTokenTooLong, isValidPort } from "./pairing";

describe("isValidPort", () => {
  it.each([1, 80, 4317, 65535])("accepte %i", (port) => {
    expect(isValidPort(port)).toBe(true);
  });

  it.each([0, -1, 65536, 1.5, Number.NaN, Number.POSITIVE_INFINITY])("refuse %s", (port) => {
    expect(isValidPort(port)).toBe(false);
  });
});

describe("createPairing", () => {
  it("rogne le token", () => {
    expect(createPairing("  abc \n", 4317)).toEqual({ token: "abc", port: 4317 });
  });

  it("refuse un token vide ou blanc", () => {
    expect(createPairing("", 4317)).toBeNull();
    expect(createPairing("   ", 4317)).toBeNull();
  });

  it("refuse un port invalide", () => {
    expect(createPairing("abc", 0)).toBeNull();
    expect(createPairing("abc", 70000)).toBeNull();
  });
});

describe("longueur du token", () => {
  it("accepte un token à la limite et refuse au-delà", () => {
    expect(isTokenTooLong("a".repeat(MAX_TOKEN_LENGTH))).toBe(false);
    expect(isTokenTooLong("a".repeat(MAX_TOKEN_LENGTH + 1))).toBe(true);
  });

  it("mesure le token rogné", () => {
    expect(isTokenTooLong(`  ${"a".repeat(MAX_TOKEN_LENGTH)}  `)).toBe(false);
  });

  it("createPairing refuse un token trop long", () => {
    expect(createPairing("a".repeat(MAX_TOKEN_LENGTH + 1), 4317)).toBeNull();
    expect(createPairing("a".repeat(MAX_TOKEN_LENGTH), 4317)).not.toBeNull();
  });
});
