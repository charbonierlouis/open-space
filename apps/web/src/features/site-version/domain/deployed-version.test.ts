import { describe, expect, it } from "vitest";
import { isSiteOutdated } from "./deployed-version";

describe("isSiteOutdated", () => {
  it("identifiants égaux : à jour", () => {
    expect(isSiteOutdated("dpl_1", "dpl_1")).toBe(false);
  });

  it("identifiants différents : une nouvelle version est déployée", () => {
    expect(isSiteOutdated("dpl_1", "dpl_2")).toBe(true);
  });

  it("sans identifiant de la page (développement) : jamais en retard", () => {
    expect(isSiteOutdated(null, "dpl_2")).toBe(false);
    expect(isSiteOutdated("", "dpl_2")).toBe(false);
  });

  it("sans identifiant déployé (réponse illisible ou développement) : jamais en retard", () => {
    expect(isSiteOutdated("dpl_1", null)).toBe(false);
    expect(isSiteOutdated("dpl_1", "")).toBe(false);
  });
});
