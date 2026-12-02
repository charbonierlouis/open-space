import { describe, expect, it } from "vitest";
import { chooseAuthMode, missingClerkKeys } from "./auth-mode";

const SECRET = { CLERK_SECRET_KEY: "sk_test_x" };
const PUBLIC = { NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_x" };

describe("chooseAuthMode : d'où vient la connexion de l'interface", () => {
  it("Clerk quand les deux clés sont configurées", () => {
    expect(chooseAuthMode({ ...SECRET, ...PUBLIC })).toBe("clerk");
    expect(chooseAuthMode({ ...SECRET, ...PUBLIC, NODE_ENV: "production" })).toBe("clerk");
  });

  it("Clerk l'emporte sur l'utilisateur de développement", () => {
    expect(chooseAuthMode({ ...SECRET, ...PUBLIC, OPEN_SPACE_DEV_USER_ID: "dev" })).toBe("clerk");
  });

  it("sans clé : « développement sans Clerk » si OPEN_SPACE_DEV_USER_ID, hors production", () => {
    expect(chooseAuthMode({ OPEN_SPACE_DEV_USER_ID: "dev", NODE_ENV: "development" })).toBe(
      "dev-user",
    );
    expect(chooseAuthMode({ OPEN_SPACE_DEV_USER_ID: "dev" })).toBe("dev-user");
  });

  it("jamais d'utilisateur fixe en production ni sur Vercel", () => {
    expect(chooseAuthMode({ OPEN_SPACE_DEV_USER_ID: "dev", NODE_ENV: "production" })).toBe(
      "unconfigured",
    );
    expect(chooseAuthMode({ OPEN_SPACE_DEV_USER_ID: "dev", VERCEL: "1" })).toBe("unconfigured");
  });

  it("sans clé ni utilisateur de développement (CI, build) : non configuré, page « Configurez Clerk »", () => {
    expect(chooseAuthMode({})).toBe("unconfigured");
    expect(chooseAuthMode({ CLERK_SECRET_KEY: "", NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "" })).toBe(
      "unconfigured",
    );
  });

  it("une seule des deux clés ne suffit pas : non configuré, même avec un utilisateur de développement", () => {
    expect(chooseAuthMode(SECRET)).toBe("unconfigured");
    expect(chooseAuthMode({ ...SECRET, OPEN_SPACE_DEV_USER_ID: "dev" })).toBe("unconfigured");
    expect(chooseAuthMode(PUBLIC)).toBe("unconfigured");
  });
});

describe("missingClerkKeys", () => {
  it("nomme les clés absentes, pour que la page explique quoi renseigner", () => {
    expect(missingClerkKeys({})).toEqual(["CLERK_SECRET_KEY", "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"]);
    expect(missingClerkKeys(SECRET)).toEqual(["NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"]);
    expect(missingClerkKeys({ ...SECRET, ...PUBLIC })).toEqual([]);
  });
});
