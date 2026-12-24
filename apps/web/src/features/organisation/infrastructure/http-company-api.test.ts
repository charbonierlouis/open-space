import { describe, expect, it } from "vitest";
import { HttpCompanyApi, type FetchLike } from "./http-company-api";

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

const dto = {
  id: "c1",
  name: "Studio Louis",
  claimedLegacy: true,
  ceoAutoAssign: false,
  maxConcurrentAgents: 3,
  createdAt: 1,
  updatedAt: 2,
};

describe("HttpCompanyApi.current : GET /api/company", () => {
  it("renvoie l'entreprise et l'issue de la connexion", async () => {
    const { fetchFn, calls } = fakeFetch(() =>
      json(200, { company: dto, outcome: "claimed_legacy", claimedLegacy: true }),
    );
    const result = await new HttpCompanyApi(fetchFn).current();
    expect(calls[0]!.url).toBe("/api/company");
    expect(calls[0]!.init?.cache).toBe("no-store");
    expect(result).toEqual({
      ok: true,
      value: {
        company: {
          id: "c1",
          name: "Studio Louis",
          claimedLegacy: true,
          ceoAutoAssign: false,
          maxConcurrentAgents: 3,
        },
        outcome: "claimed_legacy",
      },
    });
  });

  it("traduit le 401 en `unauthenticated` (retour à la connexion)", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(401, { error: { code: "unauthenticated", message: "Authentification requise." } }),
    );
    expect(await new HttpCompanyApi(fetchFn).current()).toEqual({
      ok: false,
      error: { kind: "unauthenticated" },
    });
  });

  it("est « indisponible » sur erreur serveur, API désactivée, réseau ou réponse de mauvaise forme", async () => {
    const cases: Array<() => Response> = [
      () => json(500, {}),
      () => json(503, { error: { code: "api_disabled", message: "x" } }),
      () => json(403, { error: { code: "forbidden_host", message: "x" } }),
      () => json(200, { company: dto, outcome: "inconnue" }),
      () => json(200, { company: { id: "c1" }, outcome: "existing" }),
      () => json(200, { company: { ...dto, ceoAutoAssign: undefined }, outcome: "existing" }),
      () => json(200, { company: { ...dto, maxConcurrentAgents: undefined }, outcome: "existing" }),
      () => json(200, { company: { ...dto, maxConcurrentAgents: "3" }, outcome: "existing" }),
      () => json(200, "pas un objet"),
      () => new Response("<html>", { status: 200 }),
    ];
    for (const respond of cases) {
      const { fetchFn } = fakeFetch(respond);
      expect(await new HttpCompanyApi(fetchFn).current()).toEqual({
        ok: false,
        error: { kind: "unavailable" },
      });
    }
    const failing = new HttpCompanyApi(async () => {
      throw new TypeError("réseau coupé");
    });
    expect(await failing.current()).toEqual({ ok: false, error: { kind: "unavailable" } });
  });
});

describe("HttpCompanyApi.rename : PATCH /api/company", () => {
  it("envoie { name } en JSON et renvoie l'entreprise renommée", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { company: { ...dto, name: "Nouveau" } }));
    const result = await new HttpCompanyApi(fetchFn).rename("Nouveau");
    expect(calls[0]!.url).toBe("/api/company");
    expect(calls[0]!.init?.method).toBe("PATCH");
    expect(calls[0]!.init?.body).toBe(JSON.stringify({ name: "Nouveau" }));
    expect(new Headers(calls[0]!.init?.headers).get("content-type")).toBe("application/json");
    expect(result).toEqual({
      ok: true,
      value: {
        id: "c1",
        name: "Nouveau",
        claimedLegacy: true,
        ceoAutoAssign: false,
        maxConcurrentAgents: 3,
      },
    });
  });

  it("rend le refus de l'API avec son message affichable", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(400, { error: { code: "invalid", message: "Nom invalide.", field: "name" } }),
    );
    expect(await new HttpCompanyApi(fetchFn).rename("")).toEqual({
      ok: false,
      error: { kind: "rejected", code: "invalid", message: "Nom invalide.", field: "name" },
    });
  });

  it("traduit le 401 en `unauthenticated` et le reste en « indisponible »", async () => {
    const unauthenticated = fakeFetch(() =>
      json(401, { error: { code: "unauthenticated", message: "x" } }),
    );
    expect(await new HttpCompanyApi(unauthenticated.fetchFn).rename("A")).toEqual({
      ok: false,
      error: { kind: "unauthenticated" },
    });
    const broken = fakeFetch(() => json(500, {}));
    expect(await new HttpCompanyApi(broken.fetchFn).rename("A")).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
  });
});

describe("HttpCompanyApi.setCeoAutoAssign : PATCH /api/company (#88)", () => {
  it("envoie { ceoAutoAssign } en JSON et renvoie l'entreprise à jour", async () => {
    const { fetchFn, calls } = fakeFetch(() =>
      json(200, { company: { ...dto, ceoAutoAssign: true } }),
    );
    const result = await new HttpCompanyApi(fetchFn).setCeoAutoAssign(true);
    expect(calls[0]!.url).toBe("/api/company");
    expect(calls[0]!.init?.method).toBe("PATCH");
    expect(calls[0]!.init?.body).toBe(JSON.stringify({ ceoAutoAssign: true }));
    expect(result).toEqual({
      ok: true,
      value: {
        id: "c1",
        name: "Studio Louis",
        claimedLegacy: true,
        ceoAutoAssign: true,
        maxConcurrentAgents: 3,
      },
    });
  });

  it("rend le refus 422 de l'API, traduit le 401 et le reste en « indisponible »", async () => {
    const refused = fakeFetch(() =>
      json(422, { error: { code: "invalid", message: "Refusé.", field: "name" } }),
    );
    expect(await new HttpCompanyApi(refused.fetchFn).setCeoAutoAssign(false)).toEqual({
      ok: false,
      error: { kind: "rejected", code: "invalid", message: "Refusé.", field: "name" },
    });
    const unauthenticated = fakeFetch(() =>
      json(401, { error: { code: "unauthenticated", message: "x" } }),
    );
    expect(await new HttpCompanyApi(unauthenticated.fetchFn).setCeoAutoAssign(true)).toEqual({
      ok: false,
      error: { kind: "unauthenticated" },
    });
    const broken = fakeFetch(() => json(500, {}));
    expect(await new HttpCompanyApi(broken.fetchFn).setCeoAutoAssign(true)).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
  });
});

describe("HttpCompanyApi.setAgentLimit : PATCH /api/company (#411)", () => {
  it("envoie { maxConcurrentAgents } en JSON et renvoie l'entreprise à jour", async () => {
    const { fetchFn, calls } = fakeFetch(() =>
      json(200, { company: { ...dto, maxConcurrentAgents: 8 } }),
    );
    const result = await new HttpCompanyApi(fetchFn).setAgentLimit(8);
    expect(calls[0]!.url).toBe("/api/company");
    expect(calls[0]!.init?.method).toBe("PATCH");
    expect(calls[0]!.init?.body).toBe(JSON.stringify({ maxConcurrentAgents: 8 }));
    expect(result).toMatchObject({ ok: true, value: { maxConcurrentAgents: 8 } });
  });

  it("rend le refus de l'API et traduit une panne en « indisponible »", async () => {
    const refused = fakeFetch(() =>
      json(422, { error: { code: "invalid", message: "Refusé.", field: "maxConcurrentAgents" } }),
    );
    expect(await new HttpCompanyApi(refused.fetchFn).setAgentLimit(11)).toEqual({
      ok: false,
      error: {
        kind: "rejected",
        code: "invalid",
        message: "Refusé.",
        field: "maxConcurrentAgents",
      },
    });
    const broken = fakeFetch(() => json(500, {}));
    expect(await new HttpCompanyApi(broken.fetchFn).setAgentLimit(4)).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
  });
});
