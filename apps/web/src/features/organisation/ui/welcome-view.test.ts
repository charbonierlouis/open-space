import { describe, expect, it } from "vitest";
import { DEVICE_PAIRING_NOTE, needsRename, welcomeView } from "./welcome-view";

describe("welcomeView : fenêtre « Votre entreprise est prête »", () => {
  it("première connexion : entreprise vide, sans encadré de rattachement", () => {
    expect(welcomeView("created")).toMatchObject({
      title: "Votre entreprise est prête",
      nameLabel: "Nom de votre entreprise",
      confirmLabel: "C'est parti",
      legacyNotice: null,
      deviceNote: DEVICE_PAIRING_NOTE,
    });
  });

  it("données d'avant les comptes : un encadré le dit, sans chiffres (non disponibles à ce stade)", () => {
    const view = welcomeView("claimed_legacy");
    expect(view.legacyNotice).toBe(
      "Nous avons retrouvé une entreprise créée avant les comptes. Elle est maintenant rattachée à votre compte : vos bureaux, agents et tâches sont toujours là.",
    );
    expect(view.legacyNotice).not.toMatch(/\d/);
  });

  it("dit que le lien avec l'ordinateur reste propre à chaque appareil", () => {
    expect(DEVICE_PAIRING_NOTE).toBe(
      "Le lien avec votre ordinateur reste propre à chaque navigateur et à chaque appareil : il faudra le refaire sur un autre appareil.",
    );
  });
});

describe("needsRename", () => {
  it("ne renomme que si le nom a vraiment changé (espaces ignorés)", () => {
    expect(needsRename("Mon entreprise", "Mon entreprise")).toBe(false);
    expect(needsRename("Mon entreprise", "  Mon entreprise ")).toBe(false);
    expect(needsRename("Mon entreprise", "Studio Louis")).toBe(true);
  });

  it("un nom vidé est transmis pour que l'API le refuse avec son message", () => {
    expect(needsRename("Mon entreprise", "   ")).toBe(true);
  });
});
