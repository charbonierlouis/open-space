import { describe, expect, it } from "vitest";
import { CONNECTOR_LOGIN_COOLDOWN_MS, ConnectorLoginThrottle } from "./login-throttle";

describe("ConnectorLoginThrottle : anti-rafale par connecteur", () => {
  it("autorise la première demande, refuse la répétition de près, par nom", () => {
    const throttle = new ConnectorLoginThrottle();
    expect(throttle.allows("figma", 0)).toBe(true);
    throttle.recordLaunch("figma", 0);
    expect(throttle.allows("figma", CONNECTOR_LOGIN_COOLDOWN_MS - 1)).toBe(false);
    expect(throttle.allows("autre", 1)).toBe(true);
  });

  it("autorise de nouveau une fois le délai écoulé", () => {
    const throttle = new ConnectorLoginThrottle();
    throttle.recordLaunch("figma", 0);
    expect(throttle.allows("figma", CONNECTOR_LOGIN_COOLDOWN_MS)).toBe(true);
  });

  it("forget : un lancement échoué ne bloque pas la nouvelle tentative", () => {
    const throttle = new ConnectorLoginThrottle();
    throttle.recordLaunch("figma", 0);
    throttle.forget("figma");
    expect(throttle.allows("figma", 1)).toBe(true);
  });

  it("ne garde pas indéfiniment les noms vus (mémoire bornée)", () => {
    const throttle = new ConnectorLoginThrottle();
    for (let i = 0; i < 1_000; i += 1) throttle.recordLaunch(`n${i}`, i);
    throttle.allows("x", 10 * CONNECTOR_LOGIN_COOLDOWN_MS);
    expect(throttle.size).toBeLessThan(1_000);
  });
});
