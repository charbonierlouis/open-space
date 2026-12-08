import { describe, expect, it } from "vitest";
import { siteVersionBanner } from "./site-version-banner-view";

describe("siteVersionBanner", () => {
  it("rien tant que la page est à jour", () => {
    expect(siteVersionBanner({ newVersionDetected: false, refusedByAssistant: false })).toBeNull();
  });

  it("nouvelle version détectée : proposer de recharger", () => {
    expect(siteVersionBanner({ newVersionDetected: true, refusedByAssistant: false })).toEqual({
      message: "Une nouvelle version d'Open Space est disponible.",
      actionLabel: "Recharger",
    });
  });

  it("refus de l'assistant pour une page trop ancienne : affiché aussitôt", () => {
    expect(siteVersionBanner({ newVersionDetected: false, refusedByAssistant: true })).toEqual({
      message: "Une nouvelle version d'Open Space est disponible.",
      actionLabel: "Recharger",
    });
  });
});
