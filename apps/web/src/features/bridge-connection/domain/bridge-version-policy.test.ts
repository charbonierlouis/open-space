import { describe, expect, it } from "vitest";
import {
  MIN_BRIDGE_VERSION,
  effectiveMinBridgeVersion,
  isBridgeVersionAllowed,
  parseSemver,
} from "./bridge-version-policy";

describe("parseSemver", () => {
  it("lit X.Y.Z", () => {
    expect(parseSemver("1.22.3")).toEqual([1, 22, 3]);
  });

  it.each(["", "1.2", "1.2.3.4", "v1.2.3", "1.2.3-beta.1", "01.2.3", "1.2.x", " 1.2.3"])(
    "refuse %j",
    (value) => {
      expect(parseSemver(value)).toBeNull();
    },
  );
});

describe("isBridgeVersionAllowed", () => {
  it("accepte une version égale au minimum", () => {
    expect(isBridgeVersionAllowed("1.2.3", "1.2.3")).toBe(true);
  });

  it("accepte une version supérieure (comparaison numérique, pas textuelle)", () => {
    expect(isBridgeVersionAllowed("1.10.0", "1.9.0")).toBe(true);
    expect(isBridgeVersionAllowed("2.0.0", "1.99.99")).toBe(true);
  });

  it("refuse une version inférieure", () => {
    expect(isBridgeVersionAllowed("1.2.2", "1.2.3")).toBe(false);
    expect(isBridgeVersionAllowed("0.9.9", "1.0.0")).toBe(false);
  });

  it("refuse une version illisible", () => {
    expect(isBridgeVersionAllowed("n'importe quoi", "0.0.0")).toBe(false);
    expect(isBridgeVersionAllowed("", "0.0.0")).toBe(false);
  });

  it("le minimum du code accepte toute version lisible au départ", () => {
    expect(MIN_BRIDGE_VERSION).toBe("0.0.0");
    expect(isBridgeVersionAllowed("0.0.0", MIN_BRIDGE_VERSION)).toBe(true);
  });
});

describe("effectiveMinBridgeVersion", () => {
  it("sans variable d'environnement : le minimum du code", () => {
    expect(effectiveMinBridgeVersion("1.0.0", null)).toBe("1.0.0");
  });

  it("l'environnement peut relever le minimum", () => {
    expect(effectiveMinBridgeVersion("1.0.0", "1.4.0")).toBe("1.4.0");
  });

  it("l'environnement ne peut pas abaisser le minimum du code", () => {
    expect(effectiveMinBridgeVersion("1.0.0", "0.5.0")).toBe("1.0.0");
  });

  it("une valeur illisible est ignorée", () => {
    expect(effectiveMinBridgeVersion("1.0.0", "bientôt")).toBe("1.0.0");
  });
});
