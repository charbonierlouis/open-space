import { afterEach, describe, expect, it, vi } from "vitest";
import type { OrganisationHttpDeps } from "./deps";
import * as handlers from "./handlers";
import { redactSecrets, requestSecrets, sensitiveEnvValues } from "./redact";
import { createHttpWorld } from "./testing/http-world";

// Aucun secret dans les journaux ni dans les erreurs renvoyées (#123).

const CLERK_SECRET = "sk_test_AbCdEf0123456789SecretKey";
const DATABASE_URL = "postgres://app:Mot2PasseTresSecret@db.example.com:5432/open_space";
const BEARER = "eyJhbGciOiJSUzI1NiJ9.payload.signature";
const COOKIE_VALUE = "cookie-de-session-0123456789";

const SECRETS = [CLERK_SECRET, DATABASE_URL, "Mot2PasseTresSecret", BEARER, COOKIE_VALUE];

afterEach(() => vi.restoreAllMocks());

function request() {
  return new Request("http://localhost:3000/api/offices", {
    method: "GET",
    headers: {
      host: "localhost:3000",
      authorization: `Bearer ${BEARER}`,
      cookie: `__session=${COOKIE_VALUE}; theme=dark`,
    },
  });
}

/** Monde dont le stockage plante avec un message qui contient TOUS les secrets. */
function crashingDeps(error: unknown): OrganisationHttpDeps {
  const world = createHttpWorld();
  return {
    ...world.deps,
    secrets: sensitiveEnvValues({ CLERK_SECRET_KEY: CLERK_SECRET, DATABASE_URL }),
    forCompany: () => {
      throw error;
    },
  };
}

const everything = `échec avec ${SECRETS.join(" / ")}`;

describe("erreur interne : réponse au client", () => {
  it("renvoie un 500 générique, sans le message de l'erreur ni aucun secret", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = await handlers.listOffices(request(), crashingDeps(new Error(everything)));
    expect(response.status).toBe(500);
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({
      error: { code: "internal_error", message: "Erreur interne du serveur." },
    });
    for (const secret of SECRETS) expect(text).not.toContain(secret);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("n'expose rien non plus quand l'erreur n'est pas une Error (chaîne, objet)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    for (const thrown of [everything, { token: CLERK_SECRET }]) {
      const response = await handlers.listOffices(request(), crashingDeps(thrown));
      const text = await response.text();
      for (const secret of SECRETS) expect(text).not.toContain(secret);
    }
  });
});

describe("erreur interne : journal", () => {
  const logged = (spy: { mock: { calls: unknown[][] } }) =>
    JSON.stringify(spy.mock.calls.map((call) => call.map((arg) => String(arg))));

  it("journalise l'incident (utile au diagnostic) mais masque en-têtes d'authentification, cookies et clés", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await handlers.listOffices(request(), crashingDeps(new Error(everything)));
    expect(spy).toHaveBeenCalledTimes(1);
    const text = logged(spy);
    expect(text).toContain("échec avec");
    for (const secret of SECRETS) expect(text, secret).not.toContain(secret);
  });

  it("masque aussi une valeur jetée qui n'est pas une Error", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await handlers.listOffices(request(), crashingDeps(everything));
    for (const secret of SECRETS) expect(logged(spy)).not.toContain(secret);
  });

  it("ne journalise jamais l'objet requête, les en-têtes ni la trace d'appels", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await handlers.listOffices(request(), crashingDeps(new Error("boom")));
    for (const call of spy.mock.calls) {
      for (const arg of call) {
        expect(typeof arg).toBe("string");
        expect(arg as string).not.toMatch(/\n\s+at /);
      }
    }
  });

  it("une panne de l'identité (Clerk) est journalisée masquée, la réponse reste générique", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const world = createHttpWorld();
    const deps: OrganisationHttpDeps = {
      ...world.deps,
      secrets: sensitiveEnvValues({ CLERK_SECRET_KEY: CLERK_SECRET }),
      currentUser: {
        current: async () => {
          throw new Error(`Clerk a refusé la clé ${CLERK_SECRET}`);
        },
      },
    };
    const response = await handlers.listOffices(request(), deps);
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain(CLERK_SECRET);
    expect(logged(spy)).not.toContain(CLERK_SECRET);
  });
});

describe("redactSecrets", () => {
  it("remplace chaque occurrence de chaque secret, les plus longs d'abord", () => {
    expect(
      redactSecrets(`a ${DATABASE_URL} b Mot2PasseTresSecret c`, [
        "Mot2PasseTresSecret",
        DATABASE_URL,
      ]),
    ).toBe("a [masqué] b [masqué] c");
  });

  it("ignore les secrets vides ou trop courts (ils masqueraient n'importe quoi)", () => {
    expect(redactSecrets("abc 1 abc", ["", "1", "abc"])).toBe("abc 1 abc");
  });
});

describe("requestSecrets", () => {
  it("extrait le jeton Bearer, l'en-tête complet et chaque valeur de cookie", () => {
    const secrets = requestSecrets(request());
    for (const expected of [BEARER, `Bearer ${BEARER}`, COOKIE_VALUE]) {
      expect(secrets).toContain(expected);
    }
  });

  it("couvre aussi les en-têtes de proxy et de clé d'API usuels", () => {
    const secrets = requestSecrets(
      new Request("http://x", {
        headers: {
          "proxy-authorization": "Basic dXNlcjpwYXNzd29yZA==",
          "x-api-key": "cle-api-123456",
        },
      }),
    );
    expect(secrets).toEqual(
      expect.arrayContaining(["Basic dXNlcjpwYXNzd29yZA==", "cle-api-123456"]),
    );
  });
});

describe("sensitiveEnvValues", () => {
  it("retient clés secrètes, jetons, mots de passe et URL de base ; pas les valeurs publiques", () => {
    const values = sensitiveEnvValues({
      CLERK_SECRET_KEY: CLERK_SECRET,
      DATABASE_URL,
      DATABASE_URL_UNPOOLED: "postgres://u:autremotdepasse@h/db",
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_publique1234567",
      NODE_ENV: "production",
      OPEN_SPACE_DEV_USER_ID: "dev",
      SOME_API_TOKEN: "jeton-tres-secret-1",
    });
    expect(values).toEqual(
      expect.arrayContaining([
        CLERK_SECRET,
        DATABASE_URL,
        "Mot2PasseTresSecret",
        "postgres://u:autremotdepasse@h/db",
        "autremotdepasse",
        "jeton-tres-secret-1",
      ]),
    );
    expect(values).not.toContain("pk_test_publique1234567");
    expect(values).not.toContain("production");
  });
});
