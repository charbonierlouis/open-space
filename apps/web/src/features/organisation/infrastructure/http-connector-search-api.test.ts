import { describe, expect, it } from "vitest";
import { FakeConnectorSearchApi } from "./fake-connector-search-api";
import type { FetchLike } from "./http-company-api";
import { HttpConnectorSearchApi } from "./http-connector-search-api";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function fakeFetch(respond: () => Response | Promise<Response>) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return respond();
  };
  return { fetchFn, calls };
}

const connectable = {
  kind: "connectable",
  name: "Notion",
  description: "Notes",
  url: "https://mcp.notion.com/mcp",
  transport: "http",
};

describe("HttpConnectorSearchApi : GET /api/connector-registry", () => {
  it("encode la recherche et renvoie les suggestions", async () => {
    const { fetchFn, calls } = fakeFetch(() =>
      json(200, { status: "ok", suggestions: [connectable] }),
    );
    const outcome = await new HttpConnectorSearchApi(fetchFn).search("mon service & co");
    expect(calls[0]!.url).toBe("/api/connector-registry?q=mon%20service%20%26%20co");
    expect(calls[0]!.init?.cache).toBe("no-store");
    expect(outcome).toEqual({ status: "ok", suggestions: [connectable] });
  });

  it("reconnaît les trois sortes de suggestions et recopie champ par champ", async () => {
    const key = {
      kind: "key_required",
      name: "Smithery",
      description: "",
      url: "https://server.smithery.ai/mcp",
      transport: "http",
      headerName: "Authorization",
    };
    const local = {
      kind: "local_install",
      name: "Local",
      description: "d",
      packages: [{ registryType: "npm", identifier: "@a/b" }],
    };
    const { fetchFn } = fakeFetch(() =>
      json(200, {
        status: "ok",
        suggestions: [{ ...connectable, extra: "x" }, key, { ...local, token: "x" }],
      }),
    );
    const outcome = await new HttpConnectorSearchApi(fetchFn).search("notion");
    expect(outcome).toEqual({ status: "ok", suggestions: [connectable, key, local] });
  });

  it("jette une suggestion mal formée sans refuser les autres", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(200, {
        status: "ok",
        suggestions: [
          { kind: "connectable", name: 1 },
          { kind: "inconnu" },
          null,
          { ...connectable, transport: "stdio" },
          connectable,
        ],
      }),
    );
    expect(await new HttpConnectorSearchApi(fetchFn).search("notion")).toEqual({
      status: "ok",
      suggestions: [connectable],
    });
  });

  it("relaie « indisponible »", async () => {
    const { fetchFn } = fakeFetch(() => json(200, { status: "unavailable" }));
    expect(await new HttpConnectorSearchApi(fetchFn).search("notion")).toEqual({
      status: "unavailable",
    });
  });

  it.each([401, 400, 429, 500])("le statut %i est indisponible", async (status) => {
    const { fetchFn } = fakeFetch(() => json(status, { error: { code: "x", message: "y" } }));
    expect(await new HttpConnectorSearchApi(fetchFn).search("notion")).toEqual({
      status: "unavailable",
    });
  });

  it("une panne réseau ou une réponse illisible est indisponible", async () => {
    const down = fakeFetch(() => {
      throw new TypeError("offline");
    });
    expect(await new HttpConnectorSearchApi(down.fetchFn).search("notion")).toEqual({
      status: "unavailable",
    });
    const garbage = fakeFetch(() => new Response("<html>", { status: 200 }));
    expect(await new HttpConnectorSearchApi(garbage.fetchFn).search("notion")).toEqual({
      status: "unavailable",
    });
    const shape = fakeFetch(() => json(200, { status: "ok" }));
    expect(await new HttpConnectorSearchApi(shape.fetchFn).search("notion")).toEqual({
      status: "unavailable",
    });
  });
});

describe("FakeConnectorSearchApi", () => {
  it("répond ce qu'on lui a donné et retient les recherches", async () => {
    const fake = new FakeConnectorSearchApi({ status: "ok", suggestions: [] });
    expect(await fake.search("notion")).toEqual({ status: "ok", suggestions: [] });
    fake.respond({ status: "unavailable" });
    expect(await fake.search("slack")).toEqual({ status: "unavailable" });
    expect(fake.queries).toEqual(["notion", "slack"]);
  });
});
