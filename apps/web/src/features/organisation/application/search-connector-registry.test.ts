import { describe, expect, it } from "vitest";
import type { RegistryEntry } from "../domain/connector-registry";
import type { ConnectorRegistry, RegistryAnswer } from "./connector-registry";
import { SearchConnectorRegistry } from "./search-connector-registry";

/** Faux registre : répond ce qu'on lui donne et retient les requêtes reçues. */
class FakeConnectorRegistry implements ConnectorRegistry {
  readonly queries: string[] = [];
  constructor(private readonly answer: RegistryAnswer | Error = { status: "ok", entries: [] }) {}
  async search(query: string): Promise<RegistryAnswer> {
    this.queries.push(query);
    if (this.answer instanceof Error) throw this.answer;
    return this.answer;
  }
}

const notion: RegistryEntry = {
  name: "com.notion/mcp",
  description: "Notion",
  remotes: [{ type: "streamable-http", url: "https://mcp.notion.com/mcp", headers: [] }],
  packages: [],
};

describe("recherche dans le registre des connecteurs", () => {
  it("transforme les entrées du registre en suggestions", async () => {
    const registry = new FakeConnectorRegistry({ status: "ok", entries: [notion] });
    const result = await new SearchConnectorRegistry(registry).execute("notion");
    expect(result).toEqual({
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
  });

  it("n'interroge pas le registre pour une requête vide ou trop courte", async () => {
    const registry = new FakeConnectorRegistry({ status: "ok", entries: [notion] });
    const search = new SearchConnectorRegistry(registry);
    expect(await search.execute("")).toEqual({ status: "ok", suggestions: [] });
    expect(await search.execute("   ")).toEqual({ status: "ok", suggestions: [] });
    expect(await search.execute(" n ")).toEqual({ status: "ok", suggestions: [] });
    expect(registry.queries).toEqual([]);
  });

  it("n'interroge pas le registre pour une requête trop longue", async () => {
    const registry = new FakeConnectorRegistry();
    const result = await new SearchConnectorRegistry(registry).execute("a".repeat(81));
    expect(result).toEqual({ status: "ok", suggestions: [] });
    expect(registry.queries).toEqual([]);
  });

  it("envoie au registre la requête nettoyée (espaces)", async () => {
    const registry = new FakeConnectorRegistry();
    await new SearchConnectorRegistry(registry).execute("  mon   service  ");
    expect(registry.queries).toEqual(["mon service"]);
  });

  it("distingue un registre indisponible de « aucun résultat »", async () => {
    const down = new FakeConnectorRegistry({ status: "unavailable" });
    expect(await new SearchConnectorRegistry(down).execute("notion")).toEqual({
      status: "unavailable",
    });
    const empty = new FakeConnectorRegistry({ status: "ok", entries: [] });
    expect(await new SearchConnectorRegistry(empty).execute("notion")).toEqual({
      status: "ok",
      suggestions: [],
    });
  });

  it("un adapter qui plante donne « indisponible », jamais une exception", async () => {
    const registry = new FakeConnectorRegistry(new Error("boom"));
    expect(await new SearchConnectorRegistry(registry).execute("notion")).toEqual({
      status: "unavailable",
    });
  });

  it("écarte les entrées qui ne respectent pas les règles des outils", async () => {
    const registry = new FakeConnectorRegistry({
      status: "ok",
      entries: [
        {
          ...notion,
          name: "clair",
          remotes: [{ type: "sse", url: "http://x.test/sse", headers: [] }],
        },
        notion,
      ],
    });
    const result = await new SearchConnectorRegistry(registry).execute("notion");
    expect(result).toMatchObject({ status: "ok" });
    expect(result.status === "ok" && result.suggestions.map((s) => s.name)).toEqual([
      "com.notion/mcp",
    ]);
  });
});
