import { describe, expect, it } from "vitest";
import { MAX_TOKEN_BYTES, createPairing, isTokenTooLong, isValidPort } from "./pairing";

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

describe("longueur du token (octets UTF-8 une fois encodé en JSON, comme dans app.hello)", () => {
  // Un token ASCII de n caractères occupe n + 2 octets en JSON (guillemets).
  const atLimit = "a".repeat(MAX_TOKEN_BYTES - 2);

  it("accepte un token à la limite et refuse au-delà", () => {
    expect(isTokenTooLong(atLimit)).toBe(false);
    expect(isTokenTooLong(`${atLimit}a`)).toBe(true);
  });

  it("mesure le token rogné", () => {
    expect(isTokenTooLong(`  ${atLimit}  `)).toBe(false);
  });

  it("compte les caractères multi-octets en octets", () => {
    // 400 caractères CJK = 1200 octets UTF-8 : sous la limite en caractères, au-dessus en octets.
    expect(isTokenTooLong("漢".repeat(400))).toBe(true);
    expect(isTokenTooLong("漢".repeat(300))).toBe(false);
  });

  it("compte l'échappement JSON des caractères de contrôle", () => {
    // Chaque caractère de contrôle devient \u00XX (6 octets) dans app.hello.
    expect(isTokenTooLong("a\u0001".repeat(200))).toBe(true);
  });

  it("accepte un token généré par le bridge (43 caractères base64url)", () => {
    expect(isTokenTooLong("Ab0_-".repeat(8) + "xyz")).toBe(false);
  });

  it("createPairing refuse un token trop long", () => {
    expect(createPairing(`${atLimit}a`, 4317)).toBeNull();
    expect(createPairing(atLimit, 4317)).not.toBeNull();
  });
});
