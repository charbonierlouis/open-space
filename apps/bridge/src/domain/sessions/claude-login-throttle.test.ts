import { describe, expect, it } from "vitest";
import { CLAUDE_LOGIN_COOLDOWN_MS, ClaudeLoginThrottle } from "./claude-login-throttle";

describe("ClaudeLoginThrottle : anti-rafale de la connexion à Claude (#216)", () => {
  it("la première demande ouvre un terminal", () => {
    expect(new ClaudeLoginThrottle().allows(1_000)).toBe(true);
  });

  it("une demande répétée de près n'en ouvre pas un second", () => {
    const throttle = new ClaudeLoginThrottle();
    throttle.recordLaunch(1_000);
    expect(throttle.allows(1_000 + CLAUDE_LOGIN_COOLDOWN_MS - 1)).toBe(false);
  });

  it("une demande après le délai en rouvre un", () => {
    const throttle = new ClaudeLoginThrottle();
    throttle.recordLaunch(1_000);
    expect(throttle.allows(1_000 + CLAUDE_LOGIN_COOLDOWN_MS)).toBe(true);
  });

  it("oublier un lancement permet de réessayer tout de suite (échec)", () => {
    const throttle = new ClaudeLoginThrottle();
    throttle.recordLaunch(1_000);
    throttle.forget();
    expect(throttle.allows(1_001)).toBe(true);
  });

  it("le délai est de quelques secondes, pas de minutes", () => {
    expect(CLAUDE_LOGIN_COOLDOWN_MS).toBeGreaterThanOrEqual(2_000);
    expect(CLAUDE_LOGIN_COOLDOWN_MS).toBeLessThanOrEqual(30_000);
  });
});
