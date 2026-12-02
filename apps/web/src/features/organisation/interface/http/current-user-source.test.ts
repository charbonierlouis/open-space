import { describe, expect, it } from "vitest";
import { chooseAuthMode } from "@/app/auth/auth-mode";
import {
  chooseCurrentUserSource,
  guardOptionsFor,
  mayClaimLegacyCompany,
} from "./current-user-source";
import { guardRequest } from "./guards";

const SK = { CLERK_SECRET_KEY: "sk_test_x" };
const PK = { NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_x" };

describe("chooseCurrentUserSource", () => {
  it("Clerk quand ses deux clés (secrète et publique) sont configurées", () => {
    expect(chooseCurrentUserSource({ ...SK, ...PK })).toBe("clerk");
    expect(chooseCurrentUserSource({ ...SK, ...PK, NODE_ENV: "production" })).toBe("clerk");
  });

  it("une seule des deux clés : personne, sans repli sur l'utilisateur de développement", () => {
    expect(chooseCurrentUserSource(SK)).toBe("none");
    expect(chooseCurrentUserSource(PK)).toBe("none");
    expect(chooseCurrentUserSource({ ...SK, OPEN_SPACE_DEV_USER_ID: "dev" })).toBe("none");
    expect(chooseCurrentUserSource({ ...PK, OPEN_SPACE_DEV_USER_ID: "dev" })).toBe("none");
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
    expect(chooseCurrentUserSource({ ...SK, ...PK, OPEN_SPACE_DEV_USER_ID: "dev" })).toBe("clerk");
  });
});

describe("guardOptionsFor : la garde d'API suit la même règle que la source d'identité", () => {
  const request = new Request("https://app.example/api/offices", {
    headers: { host: "app.example" },
  });

  it("clé secrète seule sur Vercel : garde fermée (API désactivée)", () => {
    const options = guardOptionsFor({ ...SK, VERCEL: "1" });
    expect(options).toMatchObject({ vercel: true, authenticated: false });
    expect(guardRequest(request, options)?.status).toBe(503);
  });

  it("clé secrète seule, hôte non local : garde fermée", () => {
    expect(guardRequest(request, guardOptionsFor(SK))?.status).toBe(403);
  });

  it("les deux clés : garde ouverte, l'identité de la session fait foi", () => {
    const options = guardOptionsFor({ ...SK, ...PK, VERCEL: "1" });
    expect(options).toMatchObject({ vercel: true, authenticated: true });
    expect(guardRequest(request, options)).toBeNull();
  });
});

describe("accord entre la source d'identité et le mode de l'interface", () => {
  const values = [undefined, "", "x"];
  const devUsers = [undefined, "dev"];
  const nodeEnvs = [undefined, "development", "production"];
  const vercels = [undefined, "1"];

  it("pour toutes les combinaisons de variables, les deux règles concordent", () => {
    for (const sk of values)
      for (const pk of values)
        for (const dev of devUsers)
          for (const nodeEnv of nodeEnvs)
            for (const vercel of vercels) {
              const env = {
                CLERK_SECRET_KEY: sk,
                NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: pk,
                OPEN_SPACE_DEV_USER_ID: dev,
                NODE_ENV: nodeEnv,
                VERCEL: vercel,
              };
              const source = chooseCurrentUserSource(env);
              const mode = chooseAuthMode(env);
              const expected =
                source === "clerk" ? "clerk" : source === "dev-user" ? "dev-user" : "unconfigured";
              expect(mode, JSON.stringify(env)).toBe(expected);
              expect(guardOptionsFor(env).authenticated, JSON.stringify(env)).toBe(
                source === "clerk",
              );
            }
  });
});

describe("mayClaimLegacyCompany : qui peut récupérer les données existantes", () => {
  it("les vrais comptes Clerk, jamais l'utilisateur de développement", () => {
    expect(mayClaimLegacyCompany({ ...SK, ...PK })).toBe(true);
    expect(mayClaimLegacyCompany({ OPEN_SPACE_DEV_USER_ID: "dev" })).toBe(false);
    expect(mayClaimLegacyCompany({})).toBe(false);
    expect(mayClaimLegacyCompany(SK)).toBe(false);
  });
});

describe("guardOptionsFor : origines supplémentaires (OPEN_SPACE_ALLOWED_ORIGINS, #123)", () => {
  it("lit une liste d'origines séparées par des virgules, normalisées", () => {
    const options = guardOptionsFor({
      OPEN_SPACE_ALLOWED_ORIGINS: " https://a.example , https://B.example/ ,http://localhost:3000",
    });
    expect(options.allowedOrigins).toEqual([
      "https://a.example",
      "https://b.example",
      "http://localhost:3000",
    ]);
  });

  it("ignore les valeurs qui ne sont pas des origines (jamais de joker)", () => {
    const options = guardOptionsFor({
      OPEN_SPACE_ALLOWED_ORIGINS:
        "*, null, a.example, https://ok.example/chemin, ftp://x.example, ",
    });
    expect(options.allowedOrigins).toEqual(["https://ok.example"]);
  });

  it("est vide sans la variable", () => {
    expect(guardOptionsFor({}).allowedOrigins).toEqual([]);
  });
});
