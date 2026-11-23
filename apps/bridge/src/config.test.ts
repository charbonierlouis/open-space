import { DEFAULT_ALLOWED_ORIGINS, DEFAULT_BRIDGE_PORT } from "@open-space/shared";
import { describe, expect, it } from "vitest";
import { loadConfig } from "./config";

describe("loadConfig", () => {
  it("applique les valeurs par défaut", () => {
    const config = loadConfig({});
    expect(config.port).toBe(DEFAULT_BRIDGE_PORT);
    expect(config.host).toBe("127.0.0.1");
    expect(config.allowedOrigins).toEqual([...DEFAULT_ALLOWED_ORIGINS]);
    expect(config.token).toBeUndefined();
  });

  it("ajoute les origins de OPEN_SPACE_ALLOWED_ORIGINS (trim, vides ignorées, dédoublonnées)", () => {
    const config = loadConfig({
      OPEN_SPACE_ALLOWED_ORIGINS:
        " https://open-space.vercel.app , ,https://autre.example,http://localhost:3000",
    });
    expect(config.allowedOrigins).toEqual([
      ...DEFAULT_ALLOWED_ORIGINS,
      "https://open-space.vercel.app",
      "https://autre.example",
    ]);
  });

  it("lit le port et le token depuis l'environnement", () => {
    const config = loadConfig({ OPEN_SPACE_BRIDGE_PORT: "5000", OPEN_SPACE_BRIDGE_TOKEN: " abc " });
    expect(config.port).toBe(5000);
    expect(config.token).toBe("abc");
  });

  it("tolère le port 0 (port éphémère)", () => {
    expect(loadConfig({ OPEN_SPACE_BRIDGE_PORT: "0" }).port).toBe(0);
  });

  it.each(["abc", "-1", "65536", "12.5"])("rejette le port invalide %j", (port) => {
    expect(() => loadConfig({ OPEN_SPACE_BRIDGE_PORT: port })).toThrow(/OPEN_SPACE_BRIDGE_PORT/);
  });

  it("traite un port vide comme absent (pas de port éphémère silencieux)", () => {
    expect(loadConfig({ OPEN_SPACE_BRIDGE_PORT: "" }).port).toBe(DEFAULT_BRIDGE_PORT);
    expect(loadConfig({ OPEN_SPACE_BRIDGE_PORT: "  " }).port).toBe(DEFAULT_BRIDGE_PORT);
  });

  it("ignore un token vide", () => {
    expect(loadConfig({ OPEN_SPACE_BRIDGE_TOKEN: "   " }).token).toBeUndefined();
  });

  it("normalise les origins (slash final, majuscules)", () => {
    const config = loadConfig({ OPEN_SPACE_ALLOWED_ORIGINS: "https://Open-Space.Vercel.app/" });
    expect(config.allowedOrigins).toContain("https://open-space.vercel.app");
  });

  it("rejette une origin invalide ou non http(s)", () => {
    expect(() => loadConfig({ OPEN_SPACE_ALLOWED_ORIGINS: "pas une url" })).toThrow(/invalide/);
    expect(() => loadConfig({ OPEN_SPACE_ALLOWED_ORIGINS: "ftp://x.example" })).toThrow(
      /protocole/,
    );
  });

  it("force toujours l'hôte 127.0.0.1", () => {
    const config = loadConfig({ OPEN_SPACE_BRIDGE_HOST: "0.0.0.0", HOST: "0.0.0.0" });
    expect(config.host).toBe("127.0.0.1");
  });
});
