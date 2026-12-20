import { describe, expect, it } from "vitest";
import {
  CONNECTOR_LOGIN_COOLDOWN_MS,
  CONNECTOR_LOGIN_TERMINAL_MAX_MS,
  ConnectorLoginThrottle,
} from "./login-throttle";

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

  it("plafond global : un seul terminal de connexion ouvert à la fois, tous noms confondus", () => {
    const throttle = new ConnectorLoginThrottle();
    expect(throttle.terminalOpen(0)).toBe(false);
    throttle.recordLaunch("figma", 0);
    expect(throttle.terminalOpen(1)).toBe(true);
    // Un autre nom n'est pas une répétition, mais le plafond s'applique.
    expect(throttle.allows("autre", 1)).toBe(true);
    throttle.release();
    expect(throttle.terminalOpen(2)).toBe(false);
  });

  it("sans fermeture signalée, le terminal est tenu pour fermé après un délai maximal", () => {
    const throttle = new ConnectorLoginThrottle();
    throttle.recordLaunch("figma", 0);
    expect(throttle.terminalOpen(CONNECTOR_LOGIN_TERMINAL_MAX_MS - 1)).toBe(true);
    expect(throttle.terminalOpen(CONNECTOR_LOGIN_TERMINAL_MAX_MS)).toBe(false);
  });

  it("forget libère aussi le plafond : un lancement échoué ne bloque personne", () => {
    const throttle = new ConnectorLoginThrottle();
    throttle.recordLaunch("figma", 0);
    throttle.forget("figma");
    expect(throttle.terminalOpen(1)).toBe(false);
  });

  it("ne garde pas indéfiniment les noms vus (mémoire bornée)", () => {
    const throttle = new ConnectorLoginThrottle();
    for (let i = 0; i < 1_000; i += 1) throttle.recordLaunch(`n${i}`, i);
    throttle.allows("x", 10 * CONNECTOR_LOGIN_COOLDOWN_MS);
    expect(throttle.size).toBeLessThan(1_000);
  });
});
