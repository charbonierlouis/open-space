import { frFR } from "@clerk/localizations";
import { describe, expect, it } from "vitest";
import { openSpaceLocalization } from "./clerk-localization";

describe("openSpaceLocalization", () => {
  it("repose sur la traduction française de Clerk", () => {
    expect(openSpaceLocalization.locale).toBe(frFR.locale);
    expect(openSpaceLocalization.signUp?.start?.title).toBe(frFR.signUp?.start?.title);
  });

  it("parle d'Open Space et d'entreprise sur la carte de connexion", () => {
    expect(openSpaceLocalization.signIn?.start?.title).toBe("Bienvenue dans Open Space");
    expect(openSpaceLocalization.signIn?.start?.actionText).toBe("Pas encore de compte ?");
    expect(openSpaceLocalization.signIn?.start?.actionLink).toBe("Créer mon entreprise");
  });

  it("garde les autres textes de la connexion en français", () => {
    expect(openSpaceLocalization.signIn?.start?.subtitle).toBe(frFR.signIn?.start?.subtitle);
  });
});
