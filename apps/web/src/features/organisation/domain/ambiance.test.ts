import { describe, expect, it } from "vitest";
import { AMBIANCES, DEFAULT_AMBIANCE, isAmbiance, parseAmbiance } from "./ambiance";

describe("Ambiance", () => {
  it("est une liste fermée de quatre ambiances, parquet clair par défaut", () => {
    expect([...AMBIANCES]).toEqual(["light_wood", "gaming", "garden", "carpet"]);
    expect(DEFAULT_AMBIANCE).toBe("light_wood");
  });

  it.each(AMBIANCES)("accepte %s", (ambiance) => {
    expect(isAmbiance(ambiance)).toBe(true);
    expect(parseAmbiance(ambiance)).toEqual({ ok: true, value: ambiance });
  });

  it.each(["", "Gaming", "marbre", " garden"])("refuse « %s » (champ ambiance)", (raw) => {
    expect(isAmbiance(raw)).toBe(false);
    expect(parseAmbiance(raw)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "ambiance" },
    });
  });

  it("n'écho pas la valeur reçue dans le message", () => {
    const result = parseAmbiance("SECRET-VALEUR");
    expect(JSON.stringify(result)).not.toContain("SECRET-VALEUR");
  });
});
