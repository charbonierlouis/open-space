import { describe, expect, it } from "vitest";
import { shouldPromptConnection } from "./first-launch";

describe("shouldPromptConnection (premier lancement sans token)", () => {
  const base = { ready: true, hasToken: false, alreadyPrompted: false };

  it("propose la fenêtre de connexion quand il n'y a pas de token enregistré", () => {
    expect(shouldPromptConnection(base)).toBe(true);
  });

  it("attend la lecture du stockage avant de décider", () => {
    expect(shouldPromptConnection({ ...base, ready: false })).toBe(false);
  });

  it("ne propose rien quand un token est déjà enregistré", () => {
    expect(shouldPromptConnection({ ...base, hasToken: true })).toBe(false);
  });

  it("ne la rouvre pas dans la même session d'onglet", () => {
    expect(shouldPromptConnection({ ...base, alreadyPrompted: true })).toBe(false);
  });
});
