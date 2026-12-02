import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { createProxy, type ClerkAuth, type WithClerk } from "./create-proxy";

const event = {} as never;
const at = (path: string) => new NextRequest(`http://localhost:3000${path}`);

/** Faux Clerk : exécute le gestionnaire avec une session choisie, comme `clerkMiddleware`. */
const fakeClerk =
  (userId: string | null): WithClerk =>
  (handler) =>
  async (request) => {
    const auth: ClerkAuth = async () => ({ userId });
    const response = await handler(auth, request);
    return response ?? new Response(null, { headers: { "x-clerk-passed": "1" } });
  };

const neverClerk: WithClerk = () => () => {
  throw new Error("Clerk ne doit pas être appelé sans clés");
};

const isPassThrough = (response: Response) => response.headers.get("x-middleware-next") === "1";

describe("proxy sans clés Clerk (CI, build, `next build`)", () => {
  const proxy = createProxy({ env: {}, withClerk: neverClerk });

  it("n'appelle jamais Clerk et renvoie les pages vers « Configurez Clerk »", async () => {
    const response = await proxy(at("/"), event);
    expect(response.status).toBe(307);
    expect(new URL(response.headers.get("location")!).pathname).toBe("/connexion");
  });

  it("laisse passer la page de connexion et l'API (qui répond 401 elle-même)", async () => {
    expect(isPassThrough(await proxy(at("/connexion"), event))).toBe(true);
    expect(isPassThrough(await proxy(at("/api/company"), event))).toBe(true);
  });
});

describe("proxy en développement sans Clerk (OPEN_SPACE_DEV_USER_ID)", () => {
  const proxy = createProxy({ env: { OPEN_SPACE_DEV_USER_ID: "dev" }, withClerk: neverClerk });

  it("affiche les pages sans connexion et renvoie la connexion vers l'accueil", async () => {
    expect(isPassThrough(await proxy(at("/"), event))).toBe(true);
    const response = await proxy(at("/connexion"), event);
    expect(response.status).toBe(307);
    expect(new URL(response.headers.get("location")!).pathname).toBe("/");
  });
});

describe("proxy avec Clerk", () => {
  const env = { CLERK_SECRET_KEY: "sk_test_x", NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_x" };

  it("sans session : redirige les pages vers la connexion, mais initialise Clerk pour /api/*", async () => {
    const proxy = createProxy({ env, withClerk: fakeClerk(null) });
    const page = await proxy(at("/"), event);
    expect(page.status).toBe(307);
    expect(new URL(page.headers.get("location")!).pathname).toBe("/connexion");
    const api = await proxy(at("/api/company"), event);
    expect(api.status).toBe(200);
    expect(api.headers.get("x-clerk-passed")).toBe("1");
  });

  it("avec session : les pages passent par Clerk sans redirection", async () => {
    const proxy = createProxy({ env, withClerk: fakeClerk("user_1") });
    const response = await proxy(at("/"), event);
    expect(response.headers.get("x-clerk-passed")).toBe("1");
  });
});
