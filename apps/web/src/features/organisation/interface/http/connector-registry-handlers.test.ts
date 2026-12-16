import { describe, expect, it } from "vitest";
import { FakeClock } from "@/testing/fake-clock";
import * as handlers from "./handlers";
import { RATE_LIMITS } from "./rate-limit-policy";
import { createHttpWorld } from "./testing/http-world";

// `GET /api/connector-registry?q=…` (#195) : recherche dans le registre officiel MCP, côté serveur.

const call = (query: string, headers: Record<string, string> = {}) =>
  new Request(`http://localhost:3000/api/connector-registry${query}`, {
    headers: { host: "localhost:3000", ...headers },
  });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = async (response: Response) => (await response.json()) as Record<string, any>;

const notion = {
  name: "com.notion/mcp",
  description: "Notion",
  remotes: [{ type: "streamable-http", url: "https://mcp.notion.com/mcp", headers: [] }],
  packages: [],
};

describe("GET /api/connector-registry", () => {
  it("renvoie les suggestions du registre", async () => {
    const world = createHttpWorld();
    world.registry.respond({ status: "ok", entries: [notion] });
    const response = await handlers.searchConnectorRegistry(call("?q=notion"), world.deps);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await json(response)).toEqual({
      status: "ok",
      suggestions: [
        {
          kind: "connectable",
          name: "com.notion/mcp",
          description: "Notion",
          url: "https://mcp.notion.com/mcp",
          transport: "http",
        },
      ],
    });
    expect(world.registry.queries).toEqual(["notion"]);
  });

  it('registre indisponible : 200 { status: "unavailable" } (distinct de « aucun résultat »)', async () => {
    const world = createHttpWorld();
    world.registry.respond({ status: "unavailable" });
    const response = await handlers.searchConnectorRegistry(call("?q=notion"), world.deps);
    expect(response.status).toBe(200);
    expect(await json(response)).toEqual({ status: "unavailable" });
  });

  it("une requête trop courte ne contacte pas le registre", async () => {
    const world = createHttpWorld();
    const response = await handlers.searchConnectorRegistry(call("?q=n"), world.deps);
    expect(await json(response)).toEqual({ status: "ok", suggestions: [] });
    expect(world.registry.queries).toEqual([]);
  });

  it("400 sans requête, avec une requête trop longue ou avec un paramètre inconnu", async () => {
    const world = createHttpWorld();
    for (const query of ["", "?q=" + "a".repeat(81), "?q=notion&limit=1000", "?autre=1"]) {
      const response = await handlers.searchConnectorRegistry(call(query), world.deps);
      expect(response.status, query).toBe(400);
      expect((await json(response)).error.code).toBe("bad_request");
    }
    expect(world.registry.queries).toEqual([]);
  });

  it("401 sans session, sans interroger le registre", async () => {
    const world = createHttpWorld();
    world.currentUser.signOut();
    const response = await handlers.searchConnectorRegistry(call("?q=notion"), world.deps);
    expect(response.status).toBe(401);
    expect(world.registry.queries).toEqual([]);
  });

  it("débit limité par utilisateur : 429 avec Retry-After, sans interroger le registre", async () => {
    const world = createHttpWorld({ clock: new FakeClock(125_000) });
    const { limit } = RATE_LIMITS.search;
    expect(limit).toBeLessThan(RATE_LIMITS.standard.limit);
    for (let i = 0; i < limit; i += 1) {
      expect((await handlers.searchConnectorRegistry(call("?q=notion"), world.deps)).status).toBe(
        200,
      );
    }
    const response = await handlers.searchConnectorRegistry(call("?q=notion"), world.deps);
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("55");
    expect(world.registry.queries).toHaveLength(limit);
  });

  it("la limite de recherche ne consomme pas le budget des lectures courantes", async () => {
    const world = createHttpWorld({ clock: new FakeClock(125_000) });
    for (let i = 0; i <= RATE_LIMITS.search.limit; i += 1) {
      await handlers.searchConnectorRegistry(call("?q=notion"), world.deps);
    }
    expect((await handlers.listOffices(call(""), world.deps)).status).toBe(200);
  });

  it("n'expose rien du registre au-delà des champs d'une suggestion", async () => {
    const world = createHttpWorld();
    world.registry.respond({
      status: "ok",
      entries: [{ ...notion, token: "SECRET" } as typeof notion],
    });
    const response = await handlers.searchConnectorRegistry(call("?q=notion"), world.deps);
    expect(JSON.stringify(await json(response))).not.toContain("SECRET");
  });
});
