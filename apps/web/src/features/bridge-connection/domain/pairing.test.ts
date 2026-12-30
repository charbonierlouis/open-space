import { describe, expect, it } from "vitest";
import {
  MAX_TOKEN_BYTES,
  createPairing,
  isTokenTooLong,
  isValidPort,
  pairingAfterConnect,
  pairingCodeFrom,
  parsePairingInput,
} from "./pairing";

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

describe("parsePairingInput", () => {
  it.each([
    ["K7M-4QX", "K7M4QX"],
    ["k7m-4qx", "K7M4QX"],
    ["K7M 4QX", "K7M4QX"],
    ["  k7m4qx \n", "K7M4QX"],
    ["K7M - 4QX", "K7M4QX"],
  ])("reconnaît le code %j", (raw, code) => {
    expect(parsePairingInput(raw)).toEqual({ kind: "code", code });
  });

  it("corrige les confusions : O devient 0, I et L deviennent 1", () => {
    expect(parsePairingInput("OIL-OIL")).toEqual({ kind: "code", code: "011011" });
    expect(parsePairingInput("o1l-k7m")).toEqual({ kind: "code", code: "011K7M" });
  });

  it("un long code (token) reste un token, rogné", () => {
    const token = "Ab0_-Ab0_-Ab0_-Ab0_-Ab0_-Ab0_-Ab0_-Ab0_-xyz";
    expect(parsePairingInput(`  ${token}\n`)).toEqual({ kind: "token", token });
  });

  it("six caractères hors de l'alphabet (U) : ce n'est pas un code, mais un token", () => {
    expect(parsePairingInput("UUUUUU")).toEqual({ kind: "token", token: "UUUUUU" });
  });

  it("cinq ou sept caractères de l'alphabet : un token", () => {
    expect(parsePairingInput("K7M4Q")).toEqual({ kind: "token", token: "K7M4Q" });
    expect(parsePairingInput("K7M4QXZ")).toEqual({ kind: "token", token: "K7M4QXZ" });
  });

  it("renvoie null pour une saisie vide ou blanche", () => {
    expect(parsePairingInput("")).toBeNull();
    expect(parsePairingInput("  \n ")).toBeNull();
  });

  it("renvoie null pour un token trop long", () => {
    expect(parsePairingInput("a".repeat(MAX_TOKEN_BYTES))).toBeNull();
  });
});

describe("pairingAfterConnect : appairage affiché après une demande de connexion", () => {
  const previous = { token: "ancien", port: 4317 };

  it("un token saisi remplace l'ancien", () => {
    expect(pairingAfterConnect(previous, { port: 4400, token: "nouveau" })).toEqual({
      token: "nouveau",
      port: 4400,
    });
  });

  it("un appairage par code garde l'ancien token (toujours enregistré) et change le port", () => {
    expect(pairingAfterConnect(previous, { port: 4400, token: null })).toEqual({
      token: "ancien",
      port: 4400,
    });
  });
});

describe("pairingCodeFrom (#252)", () => {
  it.each(["K7M4QX", "K7M-4QX", "k7m 4qx", "  k7m-4qx  "])("accepte « %s »", (raw) => {
    expect(pairingCodeFrom(raw)).toBe("K7M4QX");
  });

  it.each(["", "   ", "K7M", "K7M-4QXZ", "K7M-4Q!", "un-long-code-durable-colle-ici"])(
    "refuse « %s »",
    (raw) => {
      expect(pairingCodeFrom(raw)).toBeNull();
    },
  );
});
