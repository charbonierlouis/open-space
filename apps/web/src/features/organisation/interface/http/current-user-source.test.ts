import { describe, expect, it } from "vitest";
import { chooseCurrentUserSource } from "./current-user-source";

describe("chooseCurrentUserSource", () => {
  it("Clerk dès que sa clé secrète est configurée", () => {
    expect(chooseCurrentUserSource({ CLERK_SECRET_KEY: "sk_test_x" })).toBe("clerk");
    expect(chooseCurrentUserSource({ CLERK_SECRET_KEY: "sk_live_x", NODE_ENV: "production" })).toBe(
      "clerk",
    );
  });

  it("sans clé Clerk (CI, build, test) : personne n'est connecté, l'API répond 401", () => {
    expect(chooseCurrentUserSource({})).toBe("none");
    expect(chooseCurrentUserSource({ CLERK_SECRET_KEY: "" })).toBe("none");
  });

  it("OPEN_SPACE_DEV_USER_ID : utilisateur fixe, seulement hors production et hors Vercel", () => {
    expect(
      chooseCurrentUserSource({ OPEN_SPACE_DEV_USER_ID: "dev", NODE_ENV: "development" }),
    ).toBe("dev-user");
    expect(chooseCurrentUserSource({ OPEN_SPACE_DEV_USER_ID: "dev" })).toBe("dev-user");
    expect(chooseCurrentUserSource({ OPEN_SPACE_DEV_USER_ID: "dev", NODE_ENV: "production" })).toBe(
      "none",
    );
    expect(chooseCurrentUserSource({ OPEN_SPACE_DEV_USER_ID: "dev", VERCEL: "1" })).toBe("none");
  });

  it("Clerk l'emporte sur l'utilisateur de développement", () => {
    expect(
      chooseCurrentUserSource({ CLERK_SECRET_KEY: "sk_test_x", OPEN_SPACE_DEV_USER_ID: "dev" }),
    ).toBe("clerk");
  });
});
