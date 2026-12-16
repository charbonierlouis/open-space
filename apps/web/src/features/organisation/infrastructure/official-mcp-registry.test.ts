import { describe, expect, it } from "vitest";
import { OfficialMcpRegistry } from "./official-mcp-registry";

// Adapter du registre officiel MCP : aucun appel réseau réel, `fetch` est injecté.

const official = (isLatest = true, status = "active") => ({
  "io.modelcontextprotocol.registry/official": { status, isLatest },
});

const notionServer = {
  server: {
    $schema: "https://static.modelcontextprotocol.io/schemas/x.json",
    name: "com.notion/mcp",
    description: "Notion officiel",
    version: "1.2.0",
    websiteUrl: "https://notion.com",
    remotes: [
      { type: "streamable-http", url: "https://mcp.notion.com/mcp" },
      {
        type: "sse",
        url: "https://mcp.notion.com/sse",
        headers: [
          { name: "Authorization", isRequired: true, isSecret: true, value: "Bearer SECRET" },
        ],
      },
    ],
    packages: [{ registryType: "npm", identifier: "@notion/mcp", version: "1.0.0", extra: 1 }],
    inconnu: { a: 1 },
  },
  _meta: official(),
};

const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), { status: 200, ...init });

function setup(
  respond: (url: string, init: RequestInit) => Response | Promise<Response>,
  options: Partial<ConstructorParameters<typeof OfficialMcpRegistry>[0]> = {},
) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  let now = 1_000;
  const registry = new OfficialMcpRegistry({
    fetch: async (url, init) => {
      calls.push({ url, init: init ?? {} });
      return respond(url, init ?? {});
    },
    now: () => now,
    ...options,
  });
  return { registry, calls, advance: (ms: number) => (now += ms) };
}

describe("OfficialMcpRegistry : requête", () => {
  it("interroge GET /v0.1/servers avec la recherche encodée, la dernière version et une limite", async () => {
    const { registry, calls } = setup(() => json({ servers: [] }));
    await registry.search("mon service & co");
    const url = new URL(calls[0]!.url);
    expect(url.origin).toBe("https://registry.modelcontextprotocol.io");
    expect(url.pathname).toBe("/v0.1/servers");
    expect(url.searchParams.get("search")).toBe("mon service & co");
    expect(url.searchParams.get("version")).toBe("latest");
    expect(Number(url.searchParams.get("limit"))).toBeGreaterThan(0);
    expect(calls[0]!.init.method ?? "GET").toBe("GET");
    expect(calls[0]!.init.redirect).toBe("error");
    expect(calls[0]!.init.credentials).toBeUndefined();
  });
});

describe("OfficialMcpRegistry : lecture de la réponse", () => {
  it("recopie champ par champ : seuls les champs utiles survivent, jamais un objet brut", async () => {
    const { registry } = setup(() => json({ servers: [notionServer] }));
    const answer = await registry.search("notion");
    expect(answer).toEqual({
      status: "ok",
      entries: [
        {
          name: "com.notion/mcp",
          description: "Notion officiel",
          remotes: [
            { type: "streamable-http", url: "https://mcp.notion.com/mcp", headers: [] },
            {
              type: "sse",
              url: "https://mcp.notion.com/sse",
              headers: [{ name: "Authorization", isRequired: true, isSecret: true }],
            },
          ],
          packages: [{ registryType: "npm", identifier: "@notion/mcp" }],
        },
      ],
    });
    expect(JSON.stringify(answer)).not.toContain("SECRET");
  });

  it("garde le titre quand il existe", async () => {
    const { registry } = setup(() =>
      json({ servers: [{ ...notionServer, server: { ...notionServer.server, title: "Notion" } }] }),
    );
    const answer = await registry.search("notion");
    expect(answer.status === "ok" && answer.entries[0]!.title).toBe("Notion");
  });

  it("ne garde que la dernière version active", async () => {
    const servers = [
      { ...notionServer, _meta: official(false) },
      {
        ...notionServer,
        server: { ...notionServer.server, name: "b/b" },
        _meta: official(true, "deprecated"),
      },
      {
        ...notionServer,
        server: { ...notionServer.server, name: "c/c" },
        _meta: official(true, "deleted"),
      },
      { ...notionServer, server: { ...notionServer.server, name: "d/d" }, _meta: {} },
      { ...notionServer, server: { ...notionServer.server, name: "e/e" } },
    ];
    const { registry } = setup(() => json({ servers }));
    const answer = await registry.search("notion");
    expect(answer.status === "ok" && answer.entries.map((e) => e.name)).toEqual(["e/e"]);
  });

  it("ignore les champs inconnus et les éléments mal formés, sans tout refuser", async () => {
    const servers = [
      null,
      "texte",
      { server: null, _meta: official() },
      { server: { name: 42, description: "x" }, _meta: official() },
      {
        server: { name: "ok/ok", remotes: "non", packages: [null, { registryType: 1 }] },
        _meta: official(),
      },
      {
        server: {
          name: "f/f",
          remotes: [
            { type: "sse" },
            5,
            { type: "sse", url: "https://f.test/sse", headers: [{ isRequired: true }] },
          ],
        },
        _meta: official(),
      },
    ];
    const { registry } = setup(() => json({ servers }));
    const answer = await registry.search("ok");
    expect(answer).toEqual({
      status: "ok",
      entries: [
        { name: "ok/ok", description: "", remotes: [], packages: [] },
        {
          name: "f/f",
          description: "",
          remotes: [{ type: "sse", url: "https://f.test/sse", headers: [] }],
          packages: [],
        },
      ],
    });
  });

  it("une réponse sans liste de serveurs est indisponible", async () => {
    expect(await setup(() => json({ nope: true })).registry.search("x1")).toEqual({
      status: "unavailable",
    });
    expect(await setup(() => json([])).registry.search("x1")).toEqual({ status: "unavailable" });
  });

  it("borne le nombre d'entrées lues", async () => {
    const servers = Array.from({ length: 500 }, (_, i) => ({
      server: { name: `s/${i}` },
      _meta: official(),
    }));
    const { registry } = setup(() => json({ servers }));
    const answer = await registry.search("s");
    expect(answer.status === "ok" && answer.entries.length).toBeLessThanOrEqual(100);
  });
});

describe("OfficialMcpRegistry : registre indisponible", () => {
  it("un statut non 2xx est indisponible", async () => {
    for (const status of [404, 429, 500, 503]) {
      const { registry } = setup(() => new Response("{}", { status }));
      expect(await registry.search("notion")).toEqual({ status: "unavailable" });
    }
  });

  it("un JSON invalide est indisponible", async () => {
    const { registry } = setup(() => new Response("<html>", { status: 200 }));
    expect(await registry.search("notion")).toEqual({ status: "unavailable" });
  });

  it("une erreur réseau est indisponible", async () => {
    const { registry } = setup(() => {
      throw new TypeError("fetch failed");
    });
    expect(await registry.search("notion")).toEqual({ status: "unavailable" });
  });

  it("un registre qui ne répond pas dans le délai est indisponible (requête annulée)", async () => {
    let aborted = false;
    const { registry } = setup(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => {
            aborted = true;
            reject(new DOMException("aborted", "AbortError"));
          });
        }),
      { timeoutMs: 20 },
    );
    expect(await registry.search("notion")).toEqual({ status: "unavailable" });
    expect(aborted).toBe(true);
  });

  it("un corps qui traîne après les en-têtes est aussi coupé par le délai", async () => {
    const { registry } = setup(
      (_url, init) => {
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            init.signal?.addEventListener("abort", () => controller.error(new Error("aborted")));
          },
        });
        return new Response(body, { status: 200 });
      },
      { timeoutMs: 20 },
    );
    expect(await registry.search("notion")).toEqual({ status: "unavailable" });
  });

  it("refuse une réponse trop volumineuse annoncée par Content-Length", async () => {
    const { registry } = setup(
      () => json({ servers: [] }, { headers: { "content-length": "999999999" } }),
      { maxBytes: 1_000 },
    );
    expect(await registry.search("notion")).toEqual({ status: "unavailable" });
  });

  it("refuse une réponse trop volumineuse lue en flux, et arrête la lecture", async () => {
    let cancelled = false;
    const chunk = new TextEncoder().encode("x".repeat(400));
    const { registry } = setup(
      () =>
        new Response(
          new ReadableStream<Uint8Array>({
            pull(controller) {
              controller.enqueue(chunk);
            },
            cancel() {
              cancelled = true;
            },
          }),
          { status: 200 },
        ),
      { maxBytes: 1_000 },
    );
    expect(await registry.search("notion")).toEqual({ status: "unavailable" });
    expect(cancelled).toBe(true);
  });
});

describe("OfficialMcpRegistry : cache court", () => {
  it("ne rappelle pas le registre pour la même requête pendant la durée du cache", async () => {
    const { registry, calls, advance } = setup(() => json({ servers: [notionServer] }), {
      cacheTtlMs: 60_000,
    });
    await registry.search("Notion");
    await registry.search("  notion ");
    expect(calls).toHaveLength(1);
    advance(60_001);
    await registry.search("notion");
    expect(calls).toHaveLength(2);
  });

  it("ne met pas en cache un registre indisponible", async () => {
    let status = 500;
    const { registry, calls } = setup(() => new Response("{}", { status }));
    expect(await registry.search("notion")).toEqual({ status: "unavailable" });
    status = 200;
    expect((await registry.search("notion")).status).toBe("unavailable");
    expect(calls).toHaveLength(2);
  });

  it("borne le nombre de requêtes retenues", async () => {
    const { registry, calls } = setup(() => json({ servers: [] }), { maxCacheEntries: 2 });
    await registry.search("aa");
    await registry.search("bb");
    await registry.search("cc");
    expect(calls).toHaveLength(3);
    await registry.search("cc");
    await registry.search("bb");
    expect(calls).toHaveLength(3);
    await registry.search("aa");
    expect(calls).toHaveLength(4);
  });
});

describe("OfficialMcpRegistry : requêtes simultanées", () => {
  it("deux recherches identiques en même temps ne font qu'un appel sortant", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const { registry, calls } = setup(async () => {
      await gate;
      return json({ servers: [] });
    });
    const first = registry.search("Notion");
    const second = registry.search("  notion ");
    release();
    expect(await first).toEqual(await second);
    expect(calls).toHaveLength(1);
  });

  it("une panne partagée n'est pas gardée : la recherche suivante réinterroge", async () => {
    let fail = true;
    const { registry, calls } = setup(() =>
      fail ? new Response("x", { status: 500 }) : json({ servers: [] }),
    );
    expect(await registry.search("notion")).toEqual({ status: "unavailable" });
    fail = false;
    expect(await registry.search("notion")).toMatchObject({ status: "ok" });
    expect(calls).toHaveLength(2);
  });
});
