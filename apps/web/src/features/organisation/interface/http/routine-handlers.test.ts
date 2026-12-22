import { describe, expect, it } from "vitest";
import type { Id } from "@open-space/shared/domain";
import { FakeClock } from "../../../../testing/fake-clock";
import {
  agentFixture,
  officeFixture,
  routineFixture,
  taskFixture,
  workflowRunFixture,
} from "../../../../testing/organisation-fixtures";
import type { IdGenerator } from "../../application/ports";
import { DEFAULT_WORKFLOWS } from "../../domain/default-workflows";
import { routineDto, routineHistoryEntryDto, taskDto } from "./dto";
import * as handlers from "./handlers";
import { createHttpWorld } from "./testing/http-world";

class UuidSequence implements IdGenerator {
  private counter = 0;
  newId(): Id {
    this.counter += 1;
    return `00000000-0000-4000-8000-${String(this.counter).padStart(12, "0")}`;
  }
}

const OFFICE = "10000000-0000-4000-8000-000000000001";
const AGENT = "10000000-0000-4000-8000-000000000101";
const UNKNOWN = "20000000-0000-4000-8000-000000000000";
const NOW = Date.UTC(2025, 0, 1, 12); // mercredi 1er janvier 2025, 12:00 UTC

const call = (method: string, path: string, body?: unknown) =>
  new Request(`http://localhost:3000${path}`, {
    method,
    headers: {
      host: "localhost:3000",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
/** Corps JSON des réponses de ces routes (champs relus par les tests). */
interface Payload {
  routine: ReturnType<typeof routineDto>;
  routines: ReturnType<typeof routineDto>[];
  entries: ReturnType<typeof routineHistoryEntryDto>[];
  task: ReturnType<typeof taskDto>;
  error: { code: string; field?: string; message: string };
}
const json = async (response: Response) => (await response.json()) as Payload;

const world = async () => {
  const w = createHttpWorld({ ids: new UuidSequence(), clock: new FakeClock(NOW) });
  await w.uowFor().run(async (tx) => {
    await tx.offices.save(officeFixture({ id: OFFICE }));
    await tx.agents.save(agentFixture({ id: AGENT, officeId: OFFICE }));
  });
  return w;
};

const body = (override: object = {}) => ({
  title: "Rapport hebdomadaire",
  description: "Prépare le rapport.",
  assignee: { kind: "agent", agentId: AGENT },
  schedule: { kind: "weekly", days: [1], time: { hour: 8, minute: 0 } },
  timeZone: "Europe/Paris",
  ...override,
});

const createRoutine = async (w: Awaited<ReturnType<typeof world>>, override: object = {}) => {
  const response = await handlers.createRoutine(
    call("POST", "/api/routines", body(override)),
    w.deps,
  );
  return { response, payload: await json(response) };
};

describe("POST /api/routines", () => {
  it("crée la routine : 201, Location, résumé du planning et prochaines exécutions", async () => {
    const w = await world();
    const { response, payload } = await createRoutine(w);
    expect(response.status).toBe(201);
    expect(response.headers.get("location")).toBe(`/api/routines/${payload.routine.id}`);
    expect(payload.routine).toMatchObject({
      title: "Rapport hebdomadaire",
      description: "Prépare le rapport.",
      officeId: OFFICE,
      assignee: { kind: "agent", agentId: AGENT },
      schedule: { kind: "weekly", days: [1], time: { hour: 8, minute: 0 } },
      timeZone: "Europe/Paris",
      endsAt: null,
      missedPolicy: "run_once",
      status: "active",
      nextDueAt: Date.UTC(2025, 0, 6, 7),
      summary: "Chaque lundi à 8:00",
      approximateTime: "vers 8:00",
      nextRuns: [Date.UTC(2025, 0, 6, 7), Date.UTC(2025, 0, 13, 7), Date.UTC(2025, 0, 20, 7)],
      lastResult: null,
      runsPerWeek: 1,
      costly: false,
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("refuse la forme invalide : 400 (clé inconnue, type, destinataire inconnu)", async () => {
    const w = await world();
    for (const bad of [
      { surprise: true },
      { title: 3 },
      { assignee: { kind: "robot" } },
      { assignee: { kind: "agent" } },
      { schedule: { kind: "weekly", days: "lundi", time: { hour: 8, minute: 0 } } },
      { schedule: { kind: "hourly" } },
      { missedPolicy: "twice" },
      { endsAt: "demain" },
    ]) {
      const { response, payload } = await createRoutine(w, bad);
      expect(response.status, JSON.stringify(bad)).toBe(400);
      expect(payload.error.code).toBe("bad_request");
    }
    expect(w.memory.state(w.companyIdOf("user-test")).routines.size).toBe(0);
  });

  it("applique les règles du domaine : 422 (cron trop fréquent, fuseau, bornes)", async () => {
    const w = await world();
    const cases: [object, string][] = [
      [{ schedule: { kind: "cron", expression: "*/5 * * * *" } }, "schedule"],
      [{ schedule: { kind: "cron", expression: "pas du cron" } }, "schedule"],
      [{ schedule: { kind: "daily", time: { hour: 25, minute: 0 } } }, "schedule"],
      [{ timeZone: "Mars/Olympus" }, "timeZone"],
      [{ endsAt: 1 }, "endsAt"],
      [{ title: "" }, "title"],
    ];
    for (const [override, field] of cases) {
      const { response, payload } = await createRoutine(w, override);
      expect(response.status, JSON.stringify(override)).toBe(422);
      expect(payload.error).toMatchObject({ code: "invalid", field });
    }
  });

  it("422 pour un agent inconnu (unknown_reference)", async () => {
    const w = await world();
    const { response, payload } = await createRoutine(w, {
      assignee: { kind: "agent", agentId: UNKNOWN },
    });
    expect(response.status).toBe(422);
    expect(payload.error).toMatchObject({ code: "unknown_reference", field: "assignee" });
  });

  it("alerte de coût : toutes les 15 minutes dépasse une exécution par heure", async () => {
    const w = await world();
    const { payload } = await createRoutine(w, {
      schedule: { kind: "cron", expression: "*/15 * * * *" },
    });
    expect(payload.routine).toMatchObject({
      runsPerWeek: 672,
      costly: true,
      approximateTime: null,
    });
  });
});

describe("GET /api/routines et /api/routines/:id", () => {
  it("expose « bloquée » quand le workflow de la dernière exécution est en pause", async () => {
    const w = await world();
    const { payload } = await createRoutine(w);
    const before = await json(await handlers.listRoutines(call("GET", "/api/routines"), w.deps));
    expect(before.routines[0].blocked).toBeNull();
    await w.uowFor().run(async (tx) => {
      await tx.tasks.save(
        taskFixture({
          id: "task-blocked",
          status: "in_progress",
          officeId: OFFICE,
          agentId: AGENT,
          routine: { routineId: payload.routine.id, dueAt: NOW, manual: false },
        }),
      );
      await tx.workflowRuns.save(
        workflowRunFixture({
          id: "run-blocked",
          taskId: "task-blocked",
          status: "paused",
          pauseMessage: "Agent indisponible",
        }),
      );
    });
    const list = await json(await handlers.listRoutines(call("GET", "/api/routines"), w.deps));
    expect(list.routines[0].blocked).toEqual({
      stepName: "Écrire",
      pauseMessage: "Agent indisponible",
      runId: "run-blocked",
      taskId: "task-blocked",
    });
  });

  it("liste les routines de l'entreprise avec leur dernier résultat", async () => {
    const w = await world();
    const { payload } = await createRoutine(w);
    await w.uowFor().run((tx) =>
      tx.routines.recordSkip(payload.routine.id, {
        dueAt: Date.UTC(2025, 0, 6, 7),
        reason: "computer_off",
        missedCount: 2,
      }),
    );
    const list = await json(await handlers.listRoutines(call("GET", "/api/routines"), w.deps));
    expect(list.routines).toHaveLength(1);
    expect(list.routines[0].lastResult).toEqual({
      kind: "skipped_computer_off",
      dueAt: Date.UTC(2025, 0, 6, 7),
    });
    const one = await handlers.getRoutine(
      call("GET", `/api/routines/${payload.routine.id}`),
      w.deps,
      {
        routineId: payload.routine.id,
      },
    );
    expect(one.status).toBe(200);
  });

  it("404 pour un identifiant inconnu ou qui n'est pas un UUID", async () => {
    const w = await world();
    for (const routineId of [UNKNOWN, "pas-un-uuid"]) {
      const response = await handlers.getRoutine(
        call("GET", `/api/routines/${routineId}`),
        w.deps,
        {
          routineId,
        },
      );
      expect(response.status).toBe(404);
      expect((await json(response)).error.code).toBe("not_found");
    }
  });
});

describe("PATCH /api/routines/:id", () => {
  it("met en pause et reprend", async () => {
    const w = await world();
    const { payload } = await createRoutine(w);
    const id = payload.routine.id;
    const patch = (b: object) =>
      handlers.updateRoutine(call("PATCH", `/api/routines/${id}`, b), w.deps, { routineId: id });
    const paused = await json(await patch({ status: "paused" }));
    expect(paused.routine).toMatchObject({ status: "paused", nextRuns: [] });
    const resumed = await json(await patch({ status: "active" }));
    expect(resumed.routine.status).toBe("active");
    expect(resumed.routine.nextRuns).toHaveLength(3);
  });

  it("modifie le planning ; corps vide, état inconnu ou clé inconnue : 400 ; domaine : 422", async () => {
    const w = await world();
    const { payload } = await createRoutine(w);
    const id = payload.routine.id;
    const patch = (b: object) =>
      handlers.updateRoutine(call("PATCH", `/api/routines/${id}`, b), w.deps, { routineId: id });
    const edited = await json(
      await patch({ schedule: { kind: "daily", time: { hour: 9, minute: 30 } } }),
    );
    expect(edited.routine).toMatchObject({ summary: "Chaque jour à 9:30" });
    for (const bad of [{}, { status: "zombie" }, { id: "x" }]) {
      expect((await patch(bad)).status).toBe(400);
    }
    expect((await patch({ timeZone: "Nope/Nope" })).status).toBe(422);
  });

  it("404 sur une routine inconnue", async () => {
    const w = await world();
    const response = await handlers.updateRoutine(
      call("PATCH", `/api/routines/${UNKNOWN}`, { status: "paused" }),
      w.deps,
      { routineId: UNKNOWN },
    );
    expect(response.status).toBe(404);
  });
});

describe("DELETE /api/routines/:id", () => {
  it("supprime : 204, puis 404", async () => {
    const w = await world();
    const { payload } = await createRoutine(w);
    const id = payload.routine.id;
    const remove = () =>
      handlers.deleteRoutine(call("DELETE", `/api/routines/${id}`), w.deps, { routineId: id });
    expect((await remove()).status).toBe(204);
    expect((await remove()).status).toBe(404);
  });
});

describe("POST /api/routines/:id/run", () => {
  it("lance une exécution d'essai : 201 avec la tâche (liée à la routine, manuelle)", async () => {
    const w = await world();
    const { payload } = await createRoutine(w);
    const id = payload.routine.id;
    const response = await handlers.runRoutine(
      call("POST", `/api/routines/${id}/run`, {}),
      w.deps,
      {
        routineId: id,
      },
    );
    expect(response.status).toBe(201);
    const { task } = await json(response);
    expect(task).toMatchObject({
      title: "Rapport hebdomadaire",
      status: "todo",
      agentId: AGENT,
      routine: { routineId: id, dueAt: NOW, manual: true },
    });
    expect(response.headers.get("location")).toBe(`/api/tasks/${task.id}`);
  });

  it("refuse un corps non vide ou inconnu (400) et une routine inconnue (404)", async () => {
    const w = await world();
    const { payload } = await createRoutine(w);
    const id = payload.routine.id;
    expect(
      (
        await handlers.runRoutine(call("POST", `/api/routines/${id}/run`, { x: 1 }), w.deps, {
          routineId: id,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await handlers.runRoutine(call("POST", `/api/routines/${UNKNOWN}/run`, {}), w.deps, {
          routineId: UNKNOWN,
        })
      ).status,
    ).toBe(404);
  });
});

describe("GET /api/routines/:id/history", () => {
  it("renvoie les exécutions (tâches) et les échéances sautées, la plus récente d'abord", async () => {
    const w = await world();
    const { payload } = await createRoutine(w);
    const id = payload.routine.id;
    await w.uowFor().run(async (tx) => {
      await tx.tasks.save(
        taskFixture({
          id: "30000000-0000-4000-8000-000000000001",
          officeId: OFFICE,
          agentId: AGENT,
          status: "review",
          routine: { routineId: id, dueAt: 100, manual: false },
        }),
      );
      await tx.routines.recordSkip(id, { dueAt: 200, reason: "previous_running", missedCount: 1 });
    });
    const response = await handlers.getRoutineHistory(
      call("GET", `/api/routines/${id}/history`),
      w.deps,
      { routineId: id },
    );
    expect(response.status).toBe(200);
    const { entries } = await json(response);
    expect(entries).toMatchObject([
      { kind: "skipped", dueAt: 200, reason: "previous_running", missedCount: 1 },
      { kind: "task", dueAt: 100, task: { status: "review", routine: { routineId: id } } },
    ]);
    expect(entries[1].task).not.toHaveProperty("attempt");
  });

  it("routine workflow : chaque exécution porte son avancement (#312)", async () => {
    const w = await world();
    const { payload } = await createRoutine(w);
    const id = payload.routine.id;
    const taskId = "30000000-0000-4000-8000-000000000002";
    await w.uowFor().run(async (tx) => {
      const routine = (await tx.routines.get(id))!;
      await tx.routines.save({ ...routine, assignee: { kind: "workflow", workflowId: "wf" } });
      await tx.tasks.save(
        taskFixture({
          id: taskId,
          officeId: OFFICE,
          agentId: AGENT,
          status: "in_progress",
          routine: { routineId: id, dueAt: 100, manual: false },
        }),
      );
      await tx.workflowRuns.save(workflowRunFixture({ taskId, currentStepId: "review" }));
    });
    const response = await handlers.getRoutineHistory(
      call("GET", `/api/routines/${id}/history`),
      w.deps,
      { routineId: id },
    );
    expect((await json(response)).entries).toMatchObject([
      {
        kind: "task",
        workflowProgress: { stepIndex: 2, stepCount: 3, stepTitle: "Relire", status: "running" },
      },
    ]);
  });

  it("borne la page (`limit`) et refuse un paramètre invalide", async () => {
    const w = await world();
    const { payload } = await createRoutine(w);
    const id = payload.routine.id;
    const get = (query: string) =>
      handlers.getRoutineHistory(call("GET", `/api/routines/${id}/history${query}`), w.deps, {
        routineId: id,
      });
    expect((await get("?limit=5")).status).toBe(200);
    expect((await get("?limit=abc")).status).toBe(400);
    expect((await get("?autre=1")).status).toBe(400);
    expect((await get("?limit=0")).status).toBe(422);
  });
});

describe("cloisonnement par entreprise", () => {
  it("B ne voit, ne modifie, ne supprime ni ne lance la routine de A (404)", async () => {
    const w = await world();
    const { payload } = await createRoutine(w);
    const id = payload.routine.id;
    w.currentUser.signIn("user-b");
    const params = { routineId: id };
    const path = `/api/routines/${id}`;
    const responses = [
      await handlers.getRoutine(call("GET", path), w.deps, params),
      await handlers.updateRoutine(call("PATCH", path, { status: "paused" }), w.deps, params),
      await handlers.deleteRoutine(call("DELETE", path), w.deps, params),
      await handlers.runRoutine(call("POST", `${path}/run`, {}), w.deps, params),
      await handlers.getRoutineHistory(call("GET", `${path}/history`), w.deps, params),
    ];
    for (const response of responses) expect(response.status).toBe(404);
    const list = await json(await handlers.listRoutines(call("GET", "/api/routines"), w.deps));
    expect(list.routines).toEqual([]);
    // Et ne peut pas la cibler avec l'agent de A.
    const hijack = await handlers.createRoutine(call("POST", "/api/routines", body()), w.deps);
    expect(hijack.status).toBe(422);
    w.currentUser.signIn("user-test");
    const still = await json(await handlers.listRoutines(call("GET", "/api/routines"), w.deps));
    expect(still.routines).toHaveLength(1);
  });
});

describe("identifiant de workflow mal formé (🟠)", () => {
  const BAD = "abc";

  it("POST : 400 (forme), jamais d'erreur serveur", async () => {
    const w = await world();
    const { response, payload } = await createRoutine(w, {
      assignee: { kind: "workflow", workflowId: BAD },
      officeId: OFFICE,
    });
    expect(response.status).toBe(400);
    expect(payload.error.code).toBe("bad_request");
  });

  it("PATCH : 400 aussi", async () => {
    const w = await world();
    const { payload } = await createRoutine(w);
    const id = payload.routine.id;
    const response = await handlers.updateRoutine(
      call("PATCH", `/api/routines/${id}`, { assignee: { kind: "workflow", workflowId: BAD } }),
      w.deps,
      { routineId: id },
    );
    expect(response.status).toBe(400);
    expect((await json(response)).error.code).toBe("bad_request");
  });

  it("un workflow par défaut reste accepté (forme valide)", async () => {
    const w = await world();
    const { response } = await createRoutine(w, {
      assignee: { kind: "workflow", workflowId: DEFAULT_WORKFLOWS[0]?.id },
      officeId: OFFICE,
    });
    expect(response.status).not.toBe(400);
  });
});

describe("fuseau canonique et bornes (HTTP)", () => {
  it("le fuseau saisi en minuscules est enregistré et renvoyé en nom canonique", async () => {
    const w = await world();
    const { response, payload } = await createRoutine(w, { timeZone: "europe/paris" });
    expect(response.status).toBe(201);
    expect(payload.routine.timeZone).toBe("Europe/Paris");
  });

  it("422 : exécution unique ou fin au-delà de l'horizon (jamais 500)", async () => {
    const w = await world();
    for (const [override, field] of [
      [{ schedule: { kind: "once", at: 9e15 } }, "schedule"],
      [{ endsAt: 9e15 }, "endsAt"],
    ] as const) {
      const { response, payload } = await createRoutine(w, override);
      expect(response.status, JSON.stringify(override)).toBe(422);
      expect(payload.error).toMatchObject({ code: "invalid", field });
    }
  });
});

describe("estimation d'exécutions par semaine (HTTP)", () => {
  it("se mesure à partir de maintenant, pas du début de la routine", async () => {
    const w = await world();
    // Le 29 février n'arrive qu'une fois tous les quatre ans : la fenêtre de 28 jours depuis
    // `startsAt` (février 2024) le contient, pas celle depuis maintenant (janvier 2025).
    const id = "30000000-0000-4000-8000-000000000001";
    await w.uowFor().run((tx) =>
      tx.routines.save(
        routineFixture({
          id,
          officeId: OFFICE,
          assignee: { kind: "agent", agentId: AGENT },
          schedule: { kind: "cron", expression: "0 8 29 2 *" },
          startsAt: Date.UTC(2024, 1, 10),
          nextDueAt: Date.UTC(2028, 1, 29, 7),
        }),
      ),
    );
    const response = await handlers.getRoutine(call("GET", `/api/routines/${id}`), w.deps, {
      routineId: id,
    });
    expect((await json(response)).routine.runsPerWeek).toBe(0);
  });
});

describe("DELETE : routines supprimées avec l'agent ou le bureau", () => {
  it("congédier un agent annonce le nombre de routines supprimées (en-tête)", async () => {
    const w = await world();
    await createRoutine(w);
    const response = await handlers.deleteAgent(call("DELETE", `/api/agents/${AGENT}`), w.deps, {
      agentId: AGENT,
    });
    expect(response.status).toBe(204);
    expect(response.headers.get("x-routines-deleted")).toBe("1");
    expect(w.memory.state(w.companyIdOf("user-test")).routines.size).toBe(0);
  });

  it("fermer un bureau vide annonce 0", async () => {
    const w = await world();
    await w.uowFor().run(async (tx) => {
      await tx.offices.save(officeFixture({ id: UNKNOWN, slot: { x: 3, y: 3 } }));
    });
    const response = await handlers.deleteOffice(
      call("DELETE", `/api/offices/${UNKNOWN}`),
      w.deps,
      {
        officeId: UNKNOWN,
      },
    );
    expect(response.status).toBe(204);
    expect(response.headers.get("x-routines-deleted")).toBe("0");
  });
});
