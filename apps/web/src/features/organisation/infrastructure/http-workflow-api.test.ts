import { describe, expect, it } from "vitest";
import { workflowFixture } from "../../../testing/organisation-fixtures";
import { HttpWorkflowApi } from "./http-workflow-api";
import type { FetchLike } from "./http-company-api";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const workflow = workflowFixture();
const builtin = workflowFixture({ id: "dev-reviewed", origin: "builtin", createdAt: 0 });

function fakeFetch(respond: (url: string, init?: RequestInit) => Response) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return respond(url, init);
  };
  return { fetchFn, calls };
}

const draft = {
  name: workflow.name,
  description: workflow.description,
  steps: workflow.steps,
  startStepId: workflow.startStepId,
  maxLoops: workflow.maxLoops,
};

describe("HttpWorkflowApi : workflow créé par un agent (#213)", () => {
  const createdByAgent = { agentId: "agent-2", sourceTaskId: "task-9", requestId: "req-1" };

  it("lit la trace de l'agent créateur, recopiée champ par champ", async () => {
    const noisy = { ...workflow, createdByAgent: { ...createdByAgent, extra: 1 } };
    const { fetchFn } = fakeFetch(() => json(200, { workflows: [noisy] }));
    expect(await new HttpWorkflowApi(fetchFn).list()).toEqual({
      ok: true,
      value: [{ ...workflow, createdByAgent }],
    });
  });

  it("un serveur plus ancien n'envoie pas le champ : aucune trace", async () => {
    const { createdByAgent: _none, ...legacy } = workflow;
    void _none;
    const { fetchFn } = fakeFetch(() => json(200, { workflows: [legacy] }));
    expect(await new HttpWorkflowApi(fetchFn).list()).toEqual({
      ok: true,
      value: [{ ...workflow, createdByAgent: null }],
    });
  });

  it("une trace mal formée rend la réponse illisible", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(200, { workflows: [{ ...workflow, createdByAgent: { agentId: 1 } }] }),
    );
    expect(await new HttpWorkflowApi(fetchFn).list()).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
  });
});

describe("HttpWorkflowApi.list : GET /api/workflows", () => {
  it("renvoie les workflows (par défaut et personnels)", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { workflows: [builtin, workflow] }));
    const result = await new HttpWorkflowApi(fetchFn).list();
    expect(calls[0]!.url).toBe("/api/workflows");
    expect(calls[0]!.init?.cache).toBe("no-store");
    expect(result).toEqual({ ok: true, value: [builtin, workflow] });
  });

  it("l'agent d'une étape est une chaîne, ou nul pour un workflow par défaut ; sans le champ : illisible", async () => {
    const generic = { ...workflow, steps: workflow.steps.map((s) => ({ ...s, agentId: null })) };
    const ok = fakeFetch(() => json(200, { workflows: [generic] }));
    expect(await new HttpWorkflowApi(ok.fetchFn).list()).toEqual({ ok: true, value: [generic] });
    const { agentId: _agent, ...legacy } = workflow.steps[0] as unknown as Record<string, unknown>;
    void _agent;
    const old = fakeFetch(() =>
      json(200, { workflows: [{ ...workflow, steps: [{ ...legacy, role: "developer" }] }] }),
    );
    expect(await new HttpWorkflowApi(old.fetchFn).list()).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
  });

  it("401 : unauthenticated", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(401, { error: { code: "unauthenticated", message: "x" } }),
    );
    expect(await new HttpWorkflowApi(fetchFn).list()).toEqual({
      ok: false,
      error: { kind: "unauthenticated" },
    });
  });

  it("réponse illisible, workflow mal formé ou réseau coupé : unavailable", async () => {
    const unavailable = { ok: false, error: { kind: "unavailable" } };
    const bad = fakeFetch(() => json(200, { workflows: [{ id: 1 }] }));
    expect(await new HttpWorkflowApi(bad.fetchFn).list()).toEqual(unavailable);
    const badStep = fakeFetch(() =>
      json(200, { workflows: [{ ...workflow, steps: [{ ...workflow.steps[0], type: "autre" }] }] }),
    );
    expect(await new HttpWorkflowApi(badStep.fetchFn).list()).toEqual(unavailable);
    const down = (async () => {
      throw new Error("réseau");
    }) as FetchLike;
    expect(await new HttpWorkflowApi(down).list()).toEqual(unavailable);
    const crash = fakeFetch(() => json(500, { error: { code: "internal_error", message: "x" } }));
    expect(await new HttpWorkflowApi(crash.fetchFn).list()).toEqual(unavailable);
  });
});

describe("HttpWorkflowApi.get : GET /api/workflows/:id", () => {
  it("renvoie le workflow, identifiant encodé", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { workflow: builtin }));
    const result = await new HttpWorkflowApi(fetchFn).get("dev reviewed");
    expect(calls[0]!.url).toBe("/api/workflows/dev%20reviewed");
    expect(result).toEqual({ ok: true, value: builtin });
  });

  it("404 : refus affichable (rejected)", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(404, { error: { code: "not_found", message: "Ressource introuvable." } }),
    );
    expect(await new HttpWorkflowApi(fetchFn).get("x")).toEqual({
      ok: false,
      error: { kind: "rejected", code: "not_found", message: "Ressource introuvable." },
    });
  });
});

describe("HttpWorkflowApi.create : POST /api/workflows", () => {
  it("envoie le brouillon en JSON et renvoie le workflow créé", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(201, { workflow }));
    const result = await new HttpWorkflowApi(fetchFn).create(draft);
    expect(calls[0]!.url).toBe("/api/workflows");
    expect(calls[0]!.init?.method).toBe("POST");
    expect(new Headers(calls[0]!.init?.headers).get("content-type")).toBe("application/json");
    expect(JSON.parse(calls[0]!.init?.body as string)).toEqual(JSON.parse(JSON.stringify(draft)));
    expect(result).toEqual({ ok: true, value: workflow });
  });

  it("422 : message et champ du refus", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(422, {
        error: {
          code: "invalid",
          message: "L'étape « X » n'est jamais atteinte.",
          field: "steps.1",
        },
      }),
    );
    expect(await new HttpWorkflowApi(fetchFn).create(draft)).toEqual({
      ok: false,
      error: {
        kind: "rejected",
        code: "invalid",
        message: "L'étape « X » n'est jamais atteinte.",
        field: "steps.1",
      },
    });
  });
});

describe("HttpWorkflowApi.update : PATCH /api/workflows/:id", () => {
  it("envoie les seuls changements", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { workflow }));
    const result = await new HttpWorkflowApi(fetchFn).update("w1", { name: "Renommé" });
    expect(calls[0]!.url).toBe("/api/workflows/w1");
    expect(calls[0]!.init?.method).toBe("PATCH");
    expect(JSON.parse(calls[0]!.init?.body as string)).toEqual({ name: "Renommé" });
    expect(result.ok).toBe(true);
  });

  it("409 sur un workflow par défaut : refus workflow_builtin", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(409, { error: { code: "workflow_builtin", message: "Dupliquez-le." } }),
    );
    expect(await new HttpWorkflowApi(fetchFn).update("dev-reviewed", { name: "X" })).toEqual({
      ok: false,
      error: { kind: "rejected", code: "workflow_builtin", message: "Dupliquez-le." },
    });
  });
});

describe("HttpWorkflowApi.remove : DELETE /api/workflows/:id", () => {
  it("204 : succès sans contenu", async () => {
    const { fetchFn, calls } = fakeFetch(() => new Response(null, { status: 204 }));
    expect(await new HttpWorkflowApi(fetchFn).remove("w1")).toEqual({
      ok: true,
      value: undefined,
    });
    expect(calls[0]!.url).toBe("/api/workflows/w1");
    expect(calls[0]!.init?.method).toBe("DELETE");
  });

  it("409 : refus ; 401 : unauthenticated", async () => {
    const refused = fakeFetch(() =>
      json(409, { error: { code: "workflow_builtin", message: "Non." } }),
    );
    expect(await new HttpWorkflowApi(refused.fetchFn).remove("dev-reviewed")).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "workflow_builtin" },
    });
    const anonymous = fakeFetch(() =>
      json(401, { error: { code: "unauthenticated", message: "x" } }),
    );
    expect(await new HttpWorkflowApi(anonymous.fetchFn).remove("w1")).toEqual({
      ok: false,
      error: { kind: "unauthenticated" },
    });
  });
});

describe("HttpWorkflowApi.duplicate : POST /api/workflows/:id/duplicate", () => {
  it("sans nom : corps vide, renvoie la copie", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(201, { workflow }));
    const result = await new HttpWorkflowApi(fetchFn).duplicate("dev-reviewed");
    expect(calls[0]!.url).toBe("/api/workflows/dev-reviewed/duplicate");
    expect(calls[0]!.init?.method).toBe("POST");
    expect(JSON.parse(calls[0]!.init?.body as string)).toEqual({});
    expect(result).toEqual({ ok: true, value: workflow });
  });

  it("avec un nom choisi", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(201, { workflow }));
    await new HttpWorkflowApi(fetchFn).duplicate("dev-reviewed", "Ma version");
    expect(JSON.parse(calls[0]!.init?.body as string)).toEqual({ name: "Ma version" });
  });
});

describe("HttpWorkflowApi : étape confiée à un groupe (#417)", () => {
  const withGroup = (groupId: unknown) => ({
    ...workflow,
    steps: workflow.steps.map((step) => ({ ...step, agentId: null, groupId })),
  });
  const list = (raw: unknown) =>
    new HttpWorkflowApi(fakeFetch(() => json(200, { workflows: [raw] })).fetchFn).list();

  it("lit le groupe ; une étape d'agent n'en porte pas ; mal formé : illisible", async () => {
    expect(await list(withGroup("devs"))).toEqual({ ok: true, value: [withGroup("devs")] });
    expect(await list(workflow)).toEqual({ ok: true, value: [workflow] });
    expect(await list(withGroup(3))).toMatchObject({ ok: false });
  });
});
