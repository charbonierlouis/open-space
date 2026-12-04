import { describe, expect, it } from "vitest";
import type { FetchLike } from "./http-company-api";
import { HttpToolsApi } from "./http-tools-api";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function fakeFetch(respond: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return respond(url, init);
  };
  return { fetchFn, calls };
}

const docs = {
  id: "docs",
  kind: "connector",
  name: "Docs",
  transport: "http",
  url: "https://docs.example.com/mcp",
};

describe("HttpToolsApi.list : GET /api/company/tools", () => {
  it("renvoie les outils de l'entreprise", async () => {
    const { fetchFn, calls } = fakeFetch(() =>
      json(200, { tools: [docs, { id: "browser", kind: "browser", name: "Navigateur" }] }),
    );
    const result = await new HttpToolsApi(fetchFn).list();
    expect(calls[0]!.url).toBe("/api/company/tools");
    expect(result).toEqual({
      ok: true,
      value: [docs, { id: "browser", kind: "browser", name: "Navigateur" }],
    });
  });

  it("n'en garde que les champs d'un outil (un champ en trop est jeté)", async () => {
    const { fetchFn } = fakeFetch(() => json(200, { tools: [{ ...docs, token: "x" }] }));
    const result = await new HttpToolsApi(fetchFn).list();
    expect(result).toEqual({ ok: true, value: [docs] });
  });

  it("réponse mal formée, réseau : unavailable ; 401 : unauthenticated", async () => {
    const bad = fakeFetch(() => json(200, { tools: [{ id: 1 }] }));
    expect(await new HttpToolsApi(bad.fetchFn).list()).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
    const down: FetchLike = async () => {
      throw new Error("réseau");
    };
    expect(await new HttpToolsApi(down).list()).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
    const unauth = fakeFetch(() => json(401, { error: { code: "unauthenticated", message: "x" } }));
    expect(await new HttpToolsApi(unauth.fetchFn).list()).toEqual({
      ok: false,
      error: { kind: "unauthenticated" },
    });
  });
});

describe("HttpToolsApi.add : POST /api/company/tools", () => {
  it("envoie le brouillon, renvoie l'outil créé", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(201, { tool: docs }));
    const draft = {
      kind: "connector",
      name: "Docs",
      transport: "http",
      url: "https://docs.example.com/mcp",
    } as const;
    const result = await new HttpToolsApi(fetchFn).add(draft);
    expect(calls[0]!.url).toBe("/api/company/tools");
    expect(calls[0]!.init?.method).toBe("POST");
    expect(JSON.parse(calls[0]!.init?.body as string)).toEqual(draft);
    expect(result).toEqual({ ok: true, value: docs });
  });

  it("refus du serveur : message et champ conservés (409 tool_exists, 422/400 invalid)", async () => {
    const taken = fakeFetch(() =>
      json(409, { error: { code: "tool_exists", message: "Déjà là." } }),
    );
    expect(await new HttpToolsApi(taken.fetchFn).add({ kind: "browser", name: "N" })).toEqual({
      ok: false,
      error: { kind: "rejected", code: "tool_exists", message: "Déjà là." },
    });
    const bad = fakeFetch(() =>
      json(400, { error: { code: "invalid", field: "url", message: "URL invalide." } }),
    );
    expect(await new HttpToolsApi(bad.fetchFn).add({ kind: "browser", name: "N" })).toEqual({
      ok: false,
      error: { kind: "rejected", code: "invalid", field: "url", message: "URL invalide." },
    });
  });

  it("création sans outil lisible dans la réponse : unavailable", async () => {
    const { fetchFn } = fakeFetch(() => json(201, { tool: { id: 3 } }));
    expect(await new HttpToolsApi(fetchFn).add({ kind: "browser", name: "N" })).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
  });
});

describe("HttpToolsApi.remove : DELETE /api/company/tools/[toolId]", () => {
  it("204 : retiré", async () => {
    const { fetchFn, calls } = fakeFetch(() => new Response(null, { status: 204 }));
    const result = await new HttpToolsApi(fetchFn).remove("docs");
    expect(calls[0]!.url).toBe("/api/company/tools/docs");
    expect(calls[0]!.init?.method).toBe("DELETE");
    expect(result).toEqual({ ok: true, value: undefined });
  });

  it("l'identifiant est encodé dans le chemin", async () => {
    const { fetchFn, calls } = fakeFetch(() => new Response(null, { status: 204 }));
    await new HttpToolsApi(fetchFn).remove("a/b");
    expect(calls[0]!.url).toBe("/api/company/tools/a%2Fb");
  });

  it("404 : refus affichable", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(404, { error: { code: "not_found", message: "Outil introuvable." } }),
    );
    expect(await new HttpToolsApi(fetchFn).remove("docs")).toEqual({
      ok: false,
      error: { kind: "rejected", code: "not_found", message: "Outil introuvable." },
    });
  });
});

describe("HttpToolsApi : accès des bureaux et des agents", () => {
  it("PUT /api/offices/[id]/tools : inherit sans liste, explicit avec ses identifiants", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { office: {} }));
    const api = new HttpToolsApi(fetchFn);
    expect(await api.setOfficeAccess("o1", { mode: "inherit" })).toEqual({
      ok: true,
      value: undefined,
    });
    await api.setOfficeAccess("o1", { mode: "explicit", toolIds: ["docs"] });
    expect(calls.map((call) => [call.url, call.init?.method])).toEqual([
      ["/api/offices/o1/tools", "PUT"],
      ["/api/offices/o1/tools", "PUT"],
    ]);
    expect(JSON.parse(calls[0]!.init?.body as string)).toEqual({ mode: "inherit" });
    expect(JSON.parse(calls[1]!.init?.body as string)).toEqual({
      mode: "explicit",
      toolIds: ["docs"],
    });
  });

  it("PUT /api/agents/[id]/tools", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { agent: {} }));
    await new HttpToolsApi(fetchFn).setAgentAccess("a1", { mode: "explicit", toolIds: [] });
    expect(calls[0]!.url).toBe("/api/agents/a1/tools");
    expect(calls[0]!.init?.method).toBe("PUT");
    expect(JSON.parse(calls[0]!.init?.body as string)).toEqual({ mode: "explicit", toolIds: [] });
  });

  it("422 (sélection hors du niveau supérieur) : le message du serveur est conservé", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(422, {
        error: { code: "invalid", field: "toolIds", message: "Outils absents du bureau." },
      }),
    );
    expect(await new HttpToolsApi(fetchFn).setAgentAccess("a1", { mode: "inherit" })).toEqual({
      ok: false,
      error: {
        kind: "rejected",
        code: "invalid",
        field: "toolIds",
        message: "Outils absents du bureau.",
      },
    });
  });
});
