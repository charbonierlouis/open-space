import { describe, expect, it } from "vitest";
import { runHistoryFixture, workflowRunViewFixture } from "../../../testing/organisation-fixtures";
import type { FetchLike } from "./http-company-api";
import { HttpWorkflowRunApi } from "./http-workflow-run-api";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const run = workflowRunViewFixture({
  history: [
    runHistoryFixture({
      issue: "ko",
      finishedAt: 5,
      result: "Compte rendu",
      verdict: { outcome: "ko", comment: "Il manque un test.", missing: false },
    }),
  ],
});

function fakeFetch(respond: (url: string, init?: RequestInit) => Response) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return respond(url, init);
  };
  return { fetchFn, calls };
}

describe("HttpWorkflowRunApi : étape refusée par l'ordinateur (#466)", () => {
  it("garde la trace du refus ; toute autre valeur que `true` est ignorée", async () => {
    const entry = runHistoryFixture({ issue: "failed", finishedAt: 2, failure: "refusé" });
    const read = async (invalidCommand: unknown) => {
      const { fetchFn } = fakeFetch(() =>
        json(200, { run: { ...run, history: [{ ...entry, invalidCommand }] } }),
      );
      const result = await new HttpWorkflowRunApi(fetchFn).get("t");
      return result.ok ? result.value?.history : null;
    };
    expect(await read(true)).toEqual([{ ...entry, invalidCommand: true }]);
    expect(await read("oui")).toEqual([entry]);
  });
});

describe("HttpWorkflowRunApi : exécution lancée par un agent (#213)", () => {
  const startedByAgent = { agentId: "agent-2", sourceTaskId: "task-9", requestId: "req-1" };

  it("lit la trace de l'agent, recopiée champ par champ", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(200, { run: { ...run, startedByAgent: { ...startedByAgent, extra: 1 } } }),
    );
    expect(await new HttpWorkflowRunApi(fetchFn).get("t")).toEqual({
      ok: true,
      value: { ...run, startedByAgent },
    });
  });

  it("un serveur plus ancien n'envoie pas le champ : aucune trace", async () => {
    const { startedByAgent: _none, ...legacy } = run;
    void _none;
    const { fetchFn } = fakeFetch(() => json(200, { run: legacy }));
    expect(await new HttpWorkflowRunApi(fetchFn).get("t")).toEqual({
      ok: true,
      value: { ...run, startedByAgent: null },
    });
  });

  it("une trace mal formée rend la réponse illisible", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(200, { run: { ...run, startedByAgent: { agentId: "a" } } }),
    );
    expect(await new HttpWorkflowRunApi(fetchFn).get("t")).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
  });
});

describe("HttpWorkflowRunApi : démarrage de l'étape (#464)", () => {
  const read = (body: unknown) =>
    new HttpWorkflowRunApi(fakeFetch(() => json(200, { run: body })).fetchFn).get("t");

  it("lit une étape réservée, pas encore démarrée", async () => {
    expect(await read({ ...run, launched: false })).toMatchObject({
      ok: true,
      value: { launched: false },
    });
  });

  it("un serveur plus ancien n'envoie pas le champ : étape tenue pour démarrée", async () => {
    const { launched: _none, ...legacy } = run;
    void _none;
    expect(await read(legacy)).toMatchObject({ ok: true, value: { launched: true } });
  });

  it("un champ mal formé rend la réponse illisible", async () => {
    expect(await read({ ...run, launched: "oui" })).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
  });
});

describe("HttpWorkflowRunApi.launch : POST /api/tasks/:id/workflow", () => {
  it("envoie le workflow seul (aucun agent) et renvoie l'exécution", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(201, { run }));
    const result = await new HttpWorkflowRunApi(fetchFn).launch("task 1", "workflow-1");
    expect(calls[0]!.url).toBe("/api/tasks/task%201/workflow");
    expect(calls[0]!.init?.method).toBe("POST");
    expect(calls[0]!.init?.cache).toBe("no-store");
    expect(JSON.parse(String(calls[0]!.init?.body))).toEqual({ workflowId: "workflow-1" });
    expect(result).toEqual({ ok: true, value: run });
  });

  it("409 workflow_not_launchable et workflow_run_active : refus affichable avec son code", async () => {
    for (const code of ["workflow_not_launchable", "workflow_run_active"]) {
      const { fetchFn } = fakeFetch(() => json(409, { error: { code, message: "Refusé." } }));
      expect(await new HttpWorkflowRunApi(fetchFn).launch("t", "w")).toEqual({
        ok: false,
        error: { kind: "rejected", code, message: "Refusé." },
      });
    }
  });

  it("422 sur l'agent d'une étape : le champ steps.N.agentId est conservé", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(422, {
        error: { code: "invalid", message: "Pas de bureau.", field: "steps.1.agentId" },
      }),
    );
    expect(await new HttpWorkflowRunApi(fetchFn).launch("t", "w")).toEqual({
      ok: false,
      error: {
        kind: "rejected",
        code: "invalid",
        message: "Pas de bureau.",
        field: "steps.1.agentId",
      },
    });
  });

  it("401 : unauthenticated ; réseau coupé, 500 ou exécution mal formée : unavailable", async () => {
    const unauth = fakeFetch(() => json(401, { error: { code: "unauthenticated", message: "x" } }));
    expect(await new HttpWorkflowRunApi(unauth.fetchFn).launch("t", "w")).toEqual({
      ok: false,
      error: { kind: "unauthenticated" },
    });
    const unavailable = { ok: false, error: { kind: "unavailable" } };
    const down = (async () => {
      throw new Error("réseau");
    }) as FetchLike;
    expect(await new HttpWorkflowRunApi(down).launch("t", "w")).toEqual(unavailable);
    const crash = fakeFetch(() => json(500, { error: { code: "internal_error", message: "x" } }));
    expect(await new HttpWorkflowRunApi(crash.fetchFn).launch("t", "w")).toEqual(unavailable);
    const bad = fakeFetch(() => json(201, { run: { ...run, status: "inconnu" } }));
    expect(await new HttpWorkflowRunApi(bad.fetchFn).launch("t", "w")).toEqual(unavailable);
  });
});

describe("HttpWorkflowRunApi.get : GET /api/tasks/:id/workflow", () => {
  it("renvoie l'exécution, historique et verdicts compris", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { run }));
    const result = await new HttpWorkflowRunApi(fetchFn).get("task-1");
    expect(calls[0]!.url).toBe("/api/tasks/task-1/workflow");
    expect(calls[0]!.init?.cache).toBe("no-store");
    expect(result).toEqual({ ok: true, value: run });
  });

  it("404 : la tâche n'a pas d'exécution (succès avec null, pas une erreur)", async () => {
    const { fetchFn } = fakeFetch(() => json(404, { error: { code: "not_found", message: "x" } }));
    expect(await new HttpWorkflowRunApi(fetchFn).get("task-1")).toEqual({ ok: true, value: null });
  });

  it("garde l'arrêt pour trop de corrections et la pause", async () => {
    const stopped = workflowRunViewFixture({
      status: "stopped",
      stopReason: "too_many_loops",
      stopMessage: "Trop de corrections : à vous de décider",
    });
    const paused = workflowRunViewFixture({ status: "paused", pauseMessage: "Interrompue." });
    for (const sample of [stopped, paused]) {
      const { fetchFn } = fakeFetch(() => json(200, { run: sample }));
      expect(await new HttpWorkflowRunApi(fetchFn).get("task-1")).toEqual({
        ok: true,
        value: sample,
      });
    }
  });

  it("garde `current` (l'exécution explique-t-elle encore la tâche ?) ; absent : illisible", async () => {
    const stale = workflowRunViewFixture({ status: "stopped", stopReason: "user", current: false });
    const { fetchFn } = fakeFetch(() => json(200, { run: stale }));
    expect(await new HttpWorkflowRunApi(fetchFn).get("task-1")).toEqual({ ok: true, value: stale });
    const { current: _current, ...legacy } = stale;
    void _current;
    const old = fakeFetch(() => json(200, { run: legacy }));
    expect(await new HttpWorkflowRunApi(old.fetchFn).get("task-1")).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
  });

  it("un verdict mal formé ou une étape illisible : unavailable", async () => {
    const badVerdict = workflowRunViewFixture({
      history: [runHistoryFixture({ verdict: { outcome: "peut-être" } as never })],
    });
    const { fetchFn } = fakeFetch(() => json(200, { run: badVerdict }));
    expect(await new HttpWorkflowRunApi(fetchFn).get("task-1")).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
  });
});

describe("HttpWorkflowRunApi.retry et stop : POST …/workflow/retry|stop", () => {
  it("retry envoie un corps vide", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { run }));
    expect(await new HttpWorkflowRunApi(fetchFn).retry("task-1")).toEqual({ ok: true, value: run });
    expect(calls[0]!.url).toBe("/api/tasks/task-1/workflow/retry");
    expect(calls[0]!.init?.method).toBe("POST");
    expect(JSON.parse(String(calls[0]!.init?.body))).toEqual({});
  });

  it("stop : 409 (une session tourne) est un refus affichable", async () => {
    const { fetchFn, calls } = fakeFetch(() =>
      json(409, { error: { code: "invalid_transition", message: "Une session tourne." } }),
    );
    expect(await new HttpWorkflowRunApi(fetchFn).stop("task-1")).toEqual({
      ok: false,
      error: { kind: "rejected", code: "invalid_transition", message: "Une session tourne." },
    });
    expect(calls[0]!.url).toBe("/api/tasks/task-1/workflow/stop");
    expect(JSON.parse(String(calls[0]!.init?.body))).toEqual({});
  });
});
