import { describe, expect, it } from "vitest";
import { accountFingerprint, AuthRejection } from "./auth-rejection";

const expired = { tokenSource: "claude.ai", apiProvider: "firstParty", subscriptionType: "pro" };
const renewed = { ...expired, hasEmail: true };

describe("accountFingerprint (#216)", () => {
  it("est stable pour un même compte et change si un champ change", () => {
    expect(accountFingerprint(expired)).toBe(accountFingerprint({ ...expired }));
    expect(accountFingerprint(renewed)).not.toBe(accountFingerprint(expired));
  });

  it("ne dépend pas de l'ordre des champs", () => {
    expect(accountFingerprint({ tokenSource: "a", apiProvider: "b" })).toBe(
      accountFingerprint({ apiProvider: "b", tokenSource: "a" }),
    );
  });
});

describe("AuthRejection : authentification refusée retenue (#216)", () => {
  it("rien de retenu : ne refuse aucun compte", () => {
    expect(new AuthRejection().rejects(expired)).toBe(false);
  });

  it("refuse le compte retenu tant qu'il n'a pas changé", () => {
    const rejection = new AuthRejection();
    rejection.remember(expired);
    expect(rejection.rejects(expired)).toBe(true);
    expect(rejection.rejects({ ...expired })).toBe(true);
  });

  it("un compte différent (reconnexion) lève le refus", () => {
    const rejection = new AuthRejection();
    rejection.remember(expired);
    expect(rejection.rejects(renewed)).toBe(false);
    expect(rejection.rejects(expired)).toBe(false);
  });

  it("une session réussie oublie le refus", () => {
    const rejection = new AuthRejection();
    rejection.remember(expired);
    rejection.forget();
    expect(rejection.rejects(expired)).toBe(false);
  });

  it("compte illisible au moment du refus : refusé jusqu'à ce qu'un compte lisible diffère", () => {
    const rejection = new AuthRejection();
    rejection.rememberUnreadable();
    expect(rejection.rejects(expired)).toBe(false);
  });
});
