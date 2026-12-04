import { describe, expect, it } from "vitest";
import { isNavigationAllowed } from "./navigation-filter";

describe("isNavigationAllowed (filet : navigation de premier niveau)", () => {
  it("sans liste de domaines : tout http(s) passe", () => {
    expect(isNavigationAllowed({}, new Set(), "https://example.com/a")).toBe(true);
    expect(isNavigationAllowed({}, new Set(), "http://93.184.216.34:3000/")).toBe(true);
  });

  it("refuse toujours un schéma autre que http(s), même sans liste", () => {
    for (const url of [
      "file:///etc/passwd",
      "chrome://settings",
      "javascript:1",
      "data:text/html,x",
      "ftp://a.test/",
      "pas une url",
    ]) {
      expect(isNavigationAllowed({}, new Set(), url)).toBe(false);
    }
  });

  it("avec une liste : les domaines listés et leurs sous-domaines passent, pas les autres", () => {
    const policy = { allowedDomains: ["example.com"] };
    expect(isNavigationAllowed(policy, new Set(), "https://shop.example.com/")).toBe(true);
    expect(isNavigationAllowed(policy, new Set(), "https://autre.test/")).toBe(false);
  });

  it("un hôte approuvé par l'utilisateur ou demandé par l'agent passe même hors liste", () => {
    const policy = { allowedDomains: [] };
    expect(isNavigationAllowed(policy, new Set(["autre.test"]), "https://autre.test/x")).toBe(true);
    expect(isNavigationAllowed(policy, new Set(["autre.test"]), "https://encore.test/")).toBe(
      false,
    );
  });

  it("l'approbation vaut pour l'hôte exact, pas pour ses sous-domaines", () => {
    expect(
      isNavigationAllowed({ allowedDomains: [] }, new Set(["a.test"]), "https://b.a.test/"),
    ).toBe(false);
  });

  it("compare les hôtes sans tenir compte de la casse", () => {
    expect(
      isNavigationAllowed({ allowedDomains: [] }, new Set(["autre.test"]), "https://AUTRE.test/"),
    ).toBe(true);
  });
});
