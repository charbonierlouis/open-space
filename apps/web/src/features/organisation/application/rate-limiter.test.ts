import { describe, expect, it } from "vitest";
import { decideRateLimit, fixedWindow } from "./rate-limiter";

describe("fenêtre fixe", () => {
  it("aligne la fenêtre sur des multiples de sa durée", () => {
    expect(fixedWindow(125_000, 60_000)).toEqual({ start: 120_000, end: 180_000 });
    expect(fixedWindow(120_000, 60_000)).toEqual({ start: 120_000, end: 180_000 });
    expect(fixedWindow(179_999, 60_000)).toEqual({ start: 120_000, end: 180_000 });
    expect(fixedWindow(180_000, 60_000)).toEqual({ start: 180_000, end: 240_000 });
  });
});

describe("décision de limitation", () => {
  const rule = { limit: 3, windowMs: 60_000 };

  it("autorise jusqu'à la limite incluse et indique ce qu'il reste", () => {
    expect(decideRateLimit(1, rule, 125_000)).toEqual({ allowed: true, remaining: 2 });
    expect(decideRateLimit(3, rule, 125_000)).toEqual({ allowed: true, remaining: 0 });
  });

  it("refuse au-delà, avec un Retry-After arrondi à la seconde supérieure (jamais 0)", () => {
    expect(decideRateLimit(4, rule, 125_000)).toEqual({ allowed: false, retryAfterSeconds: 55 });
    expect(decideRateLimit(4, rule, 125_001)).toEqual({ allowed: false, retryAfterSeconds: 55 });
    expect(decideRateLimit(4, rule, 179_999)).toEqual({ allowed: false, retryAfterSeconds: 1 });
  });
});
