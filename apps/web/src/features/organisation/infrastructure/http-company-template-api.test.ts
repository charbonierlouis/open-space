import { describe, expect, it } from "vitest";
import { HttpCompanyTemplateApi } from "./http-company-template-api";
import type { FetchLike } from "./http-company-api";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const templateDto = {
  id: "content",
  name: "Créateur de contenu",
  description: "Écrire et publier.",
  icon: "✍️",
  offices: [
    {
      key: "writing",
      name: "Rédaction",
      ambiance: "garden",
      agents: [{ profileId: "p1", name: "Léa", role: "Rédactrice", color: "#fff" }],
    },
  ],
};

function fakeFetch(respond: (url: string, init?: RequestInit) => Response) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return respond(url, init);
  };
  return { fetchFn, calls };
}

describe("HttpCompanyTemplateApi.list : GET /api/company-templates", () => {
  it("renvoie les modèles", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { templates: [templateDto] }));
    const result = await new HttpCompanyTemplateApi(fetchFn).list();
    expect(calls[0]!.url).toBe("/api/company-templates");
    expect(result).toEqual({ ok: true, value: [templateDto] });
  });

  it("401 : unauthenticated ; réponse illisible ou réseau : unavailable", async () => {
    const unauth = fakeFetch(() => json(401, { error: { code: "unauthenticated", message: "x" } }));
    expect(await new HttpCompanyTemplateApi(unauth.fetchFn).list()).toEqual({
      ok: false,
      error: { kind: "unauthenticated" },
    });
    const bad = fakeFetch(() => json(200, { templates: [{ id: 1 }] }));
    expect(await new HttpCompanyTemplateApi(bad.fetchFn).list()).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
    const down: FetchLike = async () => {
      throw new Error("réseau");
    };
    expect(await new HttpCompanyTemplateApi(down).list()).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
  });
});

describe("HttpCompanyTemplateApi.apply : POST /api/company/template", () => {
  it("envoie le modèle et les projets, renvoie les comptes", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(201, { offices: 2, agents: 4 }));
    const result = await new HttpCompanyTemplateApi(fetchFn).apply("content", { writing: "blog" });
    expect(calls[0]!.url).toBe("/api/company/template");
    expect(calls[0]!.init?.method).toBe("POST");
    expect(JSON.parse(calls[0]!.init?.body as string)).toEqual({
      templateId: "content",
      projects: { writing: "blog" },
      tools: [],
    });
    expect(result).toEqual({ ok: true, value: { offices: 2, agents: 4 } });
  });

  it("envoie les outils choisis (étape « Outils »), sans autre champ que ceux d'un outil", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(201, { offices: 1, agents: 1 }));
    const tools = [
      { kind: "connector", name: "Docs", transport: "http", url: "https://docs.example.com/mcp" },
      { kind: "browser", name: "Navigateur" },
    ] as const;
    await new HttpCompanyTemplateApi(fetchFn).apply("content", { writing: "blog" }, tools);
    expect(JSON.parse(calls[0]!.init?.body as string)).toEqual({
      templateId: "content",
      projects: { writing: "blog" },
      tools,
    });
  });

  it("422 sur un outil : le refus garde son champ", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(422, { error: { code: "invalid", field: "url", message: "URL invalide." } }),
    );
    expect(
      await new HttpCompanyTemplateApi(fetchFn).apply("content", {}, [
        { kind: "connector", name: "Docs", transport: "http", url: "x" },
      ]),
    ).toEqual({
      ok: false,
      error: { kind: "rejected", code: "invalid", field: "url", message: "URL invalide." },
    });
  });

  it("409 et 422 : refus affichable", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(409, { error: { code: "company_not_empty", message: "Déjà un bureau." } }),
    );
    expect(await new HttpCompanyTemplateApi(fetchFn).apply("content", {})).toEqual({
      ok: false,
      error: { kind: "rejected", code: "company_not_empty", message: "Déjà un bureau." },
    });
  });
});
