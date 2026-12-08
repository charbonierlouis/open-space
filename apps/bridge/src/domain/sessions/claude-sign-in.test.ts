import { describe, expect, it } from "vitest";
import { signInOf } from "./claude-sign-in";

describe("signInOf (#157)", () => {
  it("abonnement : un jeton OAuth est présent", () => {
    expect(signInOf({ tokenSource: "claude.ai", apiProvider: "firstParty" })).toBe("subscription");
  });

  it("clé API : la source de clé l'emporte (pas de /login à proposer)", () => {
    expect(signInOf({ apiKeySource: "ANTHROPIC_API_KEY", apiProvider: "firstParty" })).toBe(
      "api_key",
    );
    expect(signInOf({ apiKeySource: "ANTHROPIC_API_KEY", tokenSource: "claude.ai" })).toBe(
      "api_key",
    );
  });

  it("fournisseur externe (Bedrock, Vertex, passerelle…) : l'authentification est hors Claude", () => {
    expect(signInOf({ apiProvider: "bedrock" })).toBe("external");
    expect(signInOf({ apiProvider: "gateway" })).toBe("external");
  });

  it("abonnement sans tokenSource : le compte porte un e-mail, une organisation ou un abonnement (#167)", () => {
    expect(signInOf({ hasEmail: true, apiProvider: "firstParty" })).toBe("subscription");
    expect(signInOf({ hasOrganization: true, apiProvider: "firstParty" })).toBe("subscription");
    expect(signInOf({ subscriptionType: "Claude Max", apiProvider: "firstParty" })).toBe(
      "subscription",
    );
  });

  it("le type « Claude API » renvoyé sans identifiant ne vaut pas connexion (#167)", () => {
    expect(signInOf({ subscriptionType: "Claude API", apiProvider: "firstParty" })).toBe(
      "signed_out",
    );
    expect(signInOf({ subscriptionType: "", hasEmail: false, hasOrganization: false })).toBe(
      "signed_out",
    );
  });

  it("aucun identifiant chez Anthropic : non connecté", () => {
    expect(signInOf({ apiProvider: "firstParty" })).toBe("signed_out");
    expect(signInOf({})).toBe("signed_out");
    expect(signInOf({ tokenSource: "", apiKeySource: "" })).toBe("signed_out");
  });
});
