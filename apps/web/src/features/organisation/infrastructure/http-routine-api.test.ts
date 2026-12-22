import { describe, expect, it } from "vitest";
import { routineListingFixture, taskFixture } from "../../../testing/organisation-fixtures";
import { toTaskView } from "../../../testing/to-task-view";
import type { RoutineRequest } from "../application/routine-api";
import type { FetchLike } from "./http-company-api";
import { HttpRoutineApi } from "./http-routine-api";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function fakeFetch(respond: (url: string, init?: RequestInit) => Response) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return respond(url, init);
  };
  return { fetchFn, calls };
}

const listing = routineListingFixture({
  nextRuns: [Date.UTC(2026, 11, 14, 7, 0)],
  lastResult: { kind: "validated", dueAt: Date.UTC(2026, 11, 7, 7, 0) },
});
const request: RoutineRequest = {
  title: "Rapport",
  description: "Prépare le rapport.",
  assignee: { kind: "agent", agentId: "agent-1" },
  schedule: { kind: "weekly", days: [1], time: { hour: 8, minute: 0 } },
  timeZone: "Europe/Paris",
  endsAt: null,
  missedPolicy: "run_once",
};

describe("HttpRoutineApi.list : GET /api/routines", () => {
  it("renvoie les routines avec résumé, prochaines exécutions, dernier résultat et coût", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { routines: [listing] }));
    const result = await new HttpRoutineApi(fetchFn).list();
    expect(calls[0]?.url).toBe("/api/routines");
    expect(calls[0]?.init?.cache).toBe("no-store");
    expect(result).toEqual({ ok: true, value: [listing] });
  });

  it("accepte les trois destinataires, un planning mensuel, avancé ou unique", async () => {
    const variants = [
      routineListingFixture({ id: "a", assignee: { kind: "ceo" } }),
      routineListingFixture({ id: "b", assignee: { kind: "workflow", workflowId: "w" } }),
      routineListingFixture({
        id: "c",
        schedule: { kind: "monthly", dayOfMonth: 31, time: { hour: 9, minute: 5 } },
      }),
      routineListingFixture({
        id: "d",
        schedule: { kind: "cron", expression: "0 9 * * 1-5" },
        approximateTime: null,
      }),
      routineListingFixture({ id: "e", schedule: { kind: "once", at: 5 }, endsAt: 9 }),
    ];
    const { fetchFn } = fakeFetch(() => json(200, { routines: variants }));
    expect(await new HttpRoutineApi(fetchFn).list()).toEqual({ ok: true, value: variants });
  });

  it("une réponse de forme inattendue est « indisponible »", async () => {
    for (const body of [
      { routines: [{ ...listing, schedule: { kind: "yearly" } }] },
      { routines: [{ ...listing, nextRuns: "bientôt" }] },
      { routines: [{ ...listing, lastResult: "mystère" }] },
      { routines: "non" },
    ]) {
      const { fetchFn } = fakeFetch(() => json(200, body));
      expect(await new HttpRoutineApi(fetchFn).list()).toEqual({
        ok: false,
        error: { kind: "unavailable" },
      });
    }
  });

  it("une valeur inconnue d'un serveur plus récent ne fait pas échouer la liste", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(200, {
        routines: [{ ...listing, lastResult: { kind: "mystère", dueAt: 1 }, blocked: "bizarre" }],
      }),
    );
    const result = await new HttpRoutineApi(fetchFn).list();
    expect(result).toEqual({
      ok: true,
      value: [{ ...listing, lastResult: null, blocked: null }],
    });
  });

  it("lit l'état « bloquée » et le nouveau dernier résultat", async () => {
    const blocked = {
      stepName: "Relecture",
      pauseMessage: "Agent indisponible",
      runId: "run-1",
      taskId: "task-1",
    };
    const paused = {
      ...listing,
      blocked,
      lastResult: { kind: "skipped_previous_paused", dueAt: 7 },
    };
    const { fetchFn } = fakeFetch(() => json(200, { routines: [paused] }));
    expect(await new HttpRoutineApi(fetchFn).list()).toEqual({ ok: true, value: [paused] });
  });

  it("lit l'avancement du workflow dans le dernier résultat", async () => {
    const running = {
      ...listing,
      lastResult: {
        kind: "running",
        dueAt: 7,
        workflowProgress: { stepIndex: 2, stepCount: 4, stepTitle: "Dév", status: "running" },
      },
    };
    const { fetchFn } = fakeFetch(() => json(200, { routines: [running] }));
    expect(await new HttpRoutineApi(fetchFn).list()).toEqual({ ok: true, value: [running] });
  });

  it("un 401 devient « non connecté »", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(401, { error: { code: "unauthenticated", message: "x" } }),
    );
    expect(await new HttpRoutineApi(fetchFn).list()).toEqual({
      ok: false,
      error: { kind: "unauthenticated" },
    });
  });
});

describe("HttpRoutineApi : écrire", () => {
  it("create : POST /api/routines avec la demande en JSON", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(201, { routine: listing }));
    const result = await new HttpRoutineApi(fetchFn).create(request);
    expect(calls[0]?.url).toBe("/api/routines");
    expect(calls[0]?.init?.method).toBe("POST");
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual(request);
    expect(result).toEqual({ ok: true, value: listing });
  });

  it("create : le refus 422 garde le champ", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(422, {
        error: { code: "invalid", message: "Fuseau horaire inconnu.", field: "timeZone" },
      }),
    );
    expect(await new HttpRoutineApi(fetchFn).create(request)).toEqual({
      ok: false,
      error: {
        kind: "rejected",
        code: "invalid",
        message: "Fuseau horaire inconnu.",
        field: "timeZone",
      },
    });
  });

  it("update : PATCH avec les seuls changements, et pause ou reprise par `status`", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { routine: listing }));
    const api = new HttpRoutineApi(fetchFn);
    await api.update("routine 1", { title: "Autre", endsAt: null });
    expect(calls[0]?.url).toBe("/api/routines/routine%201");
    expect(calls[0]?.init?.method).toBe("PATCH");
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({ title: "Autre", endsAt: null });
    await api.update("routine-1", { status: "paused" });
    expect(JSON.parse(String(calls[1]?.init?.body))).toEqual({ status: "paused" });
  });

  it("remove : DELETE, réponse 204 sans corps", async () => {
    const { fetchFn, calls } = fakeFetch(() => new Response(null, { status: 204 }));
    expect(await new HttpRoutineApi(fetchFn).remove("routine-1")).toEqual({
      ok: true,
      value: undefined,
    });
    expect(calls[0]?.url).toBe("/api/routines/routine-1");
    expect(calls[0]?.init?.method).toBe("DELETE");
  });

  it("runNow : POST /run avec un corps vide, renvoie la tâche créée", async () => {
    const task = toTaskView(
      taskFixture({ routine: { routineId: "routine-1", dueAt: 5, manual: true } }),
    );
    const { fetchFn, calls } = fakeFetch(() => json(201, { task }));
    const result = await new HttpRoutineApi(fetchFn).runNow("routine-1");
    expect(calls[0]?.url).toBe("/api/routines/routine-1/run");
    expect(calls[0]?.init?.method).toBe("POST");
    expect(calls[0]?.init?.body).toBe("{}");
    expect(result).toEqual({ ok: true, value: task });
  });
});

describe("HttpRoutineApi.history : GET /api/routines/:id/history", () => {
  it("renvoie les exécutions (tâches) et les échéances ignorées, avec la limite demandée", async () => {
    const task = toTaskView(
      taskFixture({ routine: { routineId: "routine-1", dueAt: 7, manual: false } }),
    );
    const entries = [
      { kind: "task", dueAt: 7, task },
      { kind: "skipped", dueAt: 3, reason: "computer_off", missedCount: 3 },
    ];
    const { fetchFn, calls } = fakeFetch(() => json(200, { entries }));
    const result = await new HttpRoutineApi(fetchFn).history("routine-1", 10);
    expect(calls[0]?.url).toBe("/api/routines/routine-1/history?limit=10");
    expect(result).toEqual({ ok: true, value: entries });
  });

  it("lit l'avancement du workflow ; une forme inconnue est ignorée sans casser l'historique", async () => {
    const task = toTaskView(
      taskFixture({ routine: { routineId: "routine-1", dueAt: 7, manual: false } }),
    );
    const workflowProgress = { stepIndex: 2, stepCount: 4, stepTitle: "Dév", status: "running" };
    const entry = { kind: "task", dueAt: 7, task };
    const { fetchFn } = fakeFetch(() =>
      json(200, {
        entries: [
          { ...entry, workflowProgress },
          { ...entry, workflowProgress: { ...workflowProgress, status: "mystère" } },
          { ...entry, workflowProgress: { ...workflowProgress, stepIndex: "deux" } },
        ],
      }),
    );
    expect(await new HttpRoutineApi(fetchFn).history("routine-1", 10)).toEqual({
      ok: true,
      value: [{ ...entry, workflowProgress }, entry, entry],
    });
  });

  it("une entrée illisible rend l'historique indisponible", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(200, { entries: [{ kind: "task", dueAt: 7, task: {} }] }),
    );
    expect(await new HttpRoutineApi(fetchFn).history("routine-1", 10)).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
  });

  it("une routine disparue : 404", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(404, { error: { code: "not_found", message: "Routine introuvable." } }),
    );
    expect(await new HttpRoutineApi(fetchFn).history("x", 10)).toEqual({
      ok: false,
      error: { kind: "rejected", code: "not_found", message: "Routine introuvable." },
    });
  });
});
