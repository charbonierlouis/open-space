import { describe, expect, it } from "vitest";
import { hasExpired, needsRefresh, TOKEN_REFRESH_MARGIN_MS } from "./token-expiry";

describe("needsRefresh(now, expiresAt, marge)", () => {
  it("faux loin de l'échéance", () => {
    expect(needsRefresh(1_000, 1_000 + 10 * 60_000, TOKEN_REFRESH_MARGIN_MS)).toBe(false);
  });

  it("vrai dans la marge, à la limite comprise", () => {
    expect(needsRefresh(1_000, 1_000 + TOKEN_REFRESH_MARGIN_MS, TOKEN_REFRESH_MARGIN_MS)).toBe(
      true,
    );
    expect(needsRefresh(1_000, 1_000 + TOKEN_REFRESH_MARGIN_MS + 1, TOKEN_REFRESH_MARGIN_MS)).toBe(
      false,
    );
  });

  it("vrai une fois l'échéance passée", () => {
    expect(needsRefresh(5_000, 1_000, TOKEN_REFRESH_MARGIN_MS)).toBe(true);
  });

  it("échéance inconnue : jamais de renouvellement préventif", () => {
    expect(needsRefresh(5_000, undefined, TOKEN_REFRESH_MARGIN_MS)).toBe(false);
  });

  it("marge par défaut d'une minute", () => {
    expect(TOKEN_REFRESH_MARGIN_MS).toBe(60_000);
  });
});

describe("hasExpired", () => {
  it("vrai à partir de l'échéance, faux avant ou si elle est inconnue", () => {
    expect(hasExpired(1_000, 1_000)).toBe(true);
    expect(hasExpired(999, 1_000)).toBe(false);
    expect(hasExpired(10_000, undefined)).toBe(false);
  });
});
