import { describe, expect, it } from "vitest";
import type { Id } from "@open-space/shared/domain";
import type { IdGenerator } from "../../application/ports";
import { FakeClock } from "../../../../testing/fake-clock";
import { createHttpWorld } from "./testing/http-world";
import {
  agentFixture,
  officeFixture,
  taskFixture,
  toolFixture,
  workflowFixture,
  workflowRunFixture,
} from "../../../../testing/organisation-fixtures";
import { DISPATCH_LEASE_MS } from "../../domain/task";
import { dispatchTasks, reconcileTasks } from "./handlers";
import { dispatchSchema, reconcileSchema } from "./schemas";

class UuidSequence implements IdGenerator {
  private counter = 0;
  newId(): Id {
    this.counter += 1;
    return `00000000-0000-4000-8000-${String(this.counter).padStart(12, "0")}`;
  }
}

const OFFICE = "10000000-0000-4000-8000-000000000001";
const AGENT = "10000000-0000-4000-8000-000000000002";
const TASK = "10000000-0000-4000-8000-000000000003";
const ATTEMPT = "30000000-0000-4000-8000-000000000001";
const NOW = 100_000;

async function setup(task: Parameters<typeof taskFixture>[0] = {}) {
  const world = createHttpWorld({ ids: new UuidSequence(), clock: new FakeClock(NOW) });
  const uow = world.uowFor();
  const deps = world.deps;
  await uow.run(async (tx) => {
    await tx.offices.save(officeFixture({ id: OFFICE, workingDirectory: "open-space" }));
    await tx.agents.save(agentFixture({ id: AGENT, officeId: OFFICE }));
    await tx.tasks.save(taskFixture({ id: TASK, officeId: OFFICE, agentId: AGENT, ...task }));
  });
  const post = (
    handler: typeof dispatchTasks,
    path: string,
    body: unknown,
    headers: Record<string, string> = {},
  ) =>
    handler(
      new Request(`http://localhost:3000${path}`, {
        method: "POST",
        headers: { host: "localhost:3000", "content-type": "application/json", ...headers },
        body: typeof body === "string" ? body : JSON.stringify(body),
      }),
      deps,
    );
  return {
    uow,
    dispatch: (body: unknown, headers?: Record<string, string>) =>
      post(dispatchTasks, "/api/tasks/dispatch", body, headers),
    reconcile: (body: unknown, headers?: Record<string, string>) =>
      post(reconcileTasks, "/api/tasks/reconcile", body, headers),
  };
}

const json = async (response: Response) =>
  (await response.json()) as { assignments?: unknown; lost?: unknown; error?: { code: string } };

describe("schémas dispatch et reconcile", () => {
  it.each([1, 32, 64])("accepte une capacité de %i", (capacity) => {
    expect(dispatchSchema.safeParse({ capacity }).success).toBe(true);
  });
  it.each([0, 65, -1, 1.5, "3", null, undefined])("refuse la capacité %s", (capacity) => {
    expect(dispatchSchema.safeParse({ capacity }).success).toBe(false);
  });
  it("refuse une clé inconnue", () => {
    expect(dispatchSchema.safeParse({ capacity: 1, extra: 1 }).success).toBe(false);
  });
  it("reconcile : accepte 0 à 256 sessions vivantes, uuid obligatoires", () => {
    const entry = { taskId: TASK, attemptId: ATTEMPT };
    expect(reconcileSchema.safeParse({ alive: [] }).success).toBe(true);
    expect(reconcileSchema.safeParse({ alive: Array(256).fill(entry) }).success).toBe(true);
    expect(reconcileSchema.safeParse({ alive: Array(257).fill(entry) }).success).toBe(false);
    expect(reconcileSchema.safeParse({ alive: [{ ...entry, taskId: "x" }] }).success).toBe(false);
    expect(reconcileSchema.safeParse({ alive: [{ ...entry, attemptId: "x" }] }).success).toBe(
      false,
    );
    expect(reconcileSchema.safeParse({ alive: [{ taskId: TASK }] }).success).toBe(false);
    expect(reconcileSchema.safeParse({ alive: [{ ...entry, extra: 1 }] }).success).toBe(false);
    expect(reconcileSchema.safeParse({}).success).toBe(false);
  });
});

describe("dispatch : sessions vivantes (#465)", () => {
  const entry = { taskId: TASK, attemptId: ATTEMPT };
  const parse = (alive: unknown) => dispatchSchema.safeParse({ capacity: 1, alive }).success;

  it("accepte le champ facultatif, au même plafond que reconcile", () => {
    expect(parse([])).toBe(true);
    expect(parse(Array(64).fill(entry))).toBe(true);
    expect(parse(Array(65).fill(entry))).toBe(false);
  });

  it.each([
    "x",
    null,
    [{ taskId: TASK }],
    [{ ...entry, attemptId: "x" }],
    [{ ...entry, extra: 1 }],
  ])("refuse %j", (alive) => {
    expect(parse(alive)).toBe(false);
  });

  it("la route libère une étape expirée seulement si `alive` est fourni", async () => {
    const { uow, dispatch } = await setup({
      status: "in_progress",
      attempt: { id: ATTEMPT, claimedAt: NOW - DISPATCH_LEASE_MS },
    });
    await uow.run((tx) =>
      tx.workflowRuns.save(
        workflowRunFixture({
          taskId: TASK,
          currentAttemptId: ATTEMPT,
          steps: workflowFixture().steps.map((step) => ({ ...step, agentId: AGENT })),
          history: [
            {
              stepId: "write",
              agentId: AGENT,
              attemptId: ATTEMPT,
              startedAt: NOW - DISPATCH_LEASE_MS,
              finishedAt: null,
              issue: "running",
              result: null,
              resultTruncated: false,
              verdict: null,
              failure: null,
              launchedAt: null,
            },
          ],
        }),
      ),
    );
    expect((await json(await dispatch({ capacity: 1 }))).assignments).toEqual([]);
    const released = await json(await dispatch({ capacity: 1, alive: [] }));
    expect(released.assignments).toMatchObject([{ taskId: TASK, agent: { id: AGENT } }]);
  });
});

describe("POST /api/tasks/dispatch", () => {
  it("réserve la tâche et renvoie l'affectation au format task.assign (200)", async () => {
    const { dispatch, uow } = await setup({ title: "Écrire", description: "Détails" });
    const response = await dispatch({ capacity: 4 });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const { assignments } = await json(response);
    expect(assignments).toEqual([
      {
        taskId: TASK,
        attemptId: "00000000-0000-4000-8000-000000000001",
        agent: {
          id: AGENT,
          name: "Ada",
          systemPrompt: "Tu es Ada.",
          allowedTools: ["Read", "Grep"],
          skillLevels: {},
          toolApproval: "auto_read_only",
          model: "",
        },
        workingDirectory: "open-space",
        prompt: "Écrire\n\nDétails",
        tools: [],
        organisation: {
          offices: [{ officeId: OFFICE, name: "Open Space" }],
          team: [{ agentId: AGENT, name: "Ada", role: "Développeuse", officeId: OFFICE }],
          sourceDepth: 0,
          remainingTaskCreations: 5,
          workflows: {
            catalog: [],
            truncated: false,
            remainingWorkflowCreations: 2,
            remainingWorkflowStarts: 5,
          },
        },
      },
    ]);
    expect(uow.snapshot().tasks[0]?.attempt).toEqual({
      id: "00000000-0000-4000-8000-000000000001",
      claimedAt: NOW,
    });
  });

  it("transmet au navigateur les outils effectifs de l'agent, sans secret (#116)", async () => {
    const { dispatch, uow } = await setup();
    await uow.run(async (tx) => {
      await tx.tools.save(toolFixture({ id: "docs" }));
      await tx.tools.save(toolFixture({ id: "autre", name: "Autre" }));
      await tx.tools.save({ id: "browser", kind: "browser", name: "Navigateur" });
      const agent = await tx.agents.get(AGENT);
      await tx.agents.save({
        ...agent!,
        toolAccess: { mode: "explicit", toolIds: ["docs", "browser"] },
      });
    });
    const { assignments } = await json(await dispatch({ capacity: 4 }));
    expect(assignments).toEqual([
      expect.objectContaining({
        tools: [
          { id: "browser", kind: "browser", name: "Navigateur" },
          { id: "docs", kind: "plugin", name: "Documentation", path: "plugins/docs" },
        ],
      }),
    ]);
  });

  it("renvoie une liste vide quand rien n'est répartissable", async () => {
    const { dispatch } = await setup({ status: "review" });
    expect(await json(await dispatch({ capacity: 4 }))).toEqual({ assignments: [] });
  });

  it("un second appel ne renvoie pas la tâche réservée", async () => {
    const { dispatch } = await setup();
    await dispatch({ capacity: 4 });
    expect(await json(await dispatch({ capacity: 4 }))).toEqual({ assignments: [] });
  });

  it.each([
    ["capacité 0", { capacity: 0 }],
    ["capacité 65", { capacity: 65 }],
    ["capacité absente", {}],
    ["clé inconnue", { capacity: 1, extra: true }],
    ["corps non objet", [1]],
  ])("répond 400 pour %s", async (_label, body) => {
    const { dispatch } = await setup();
    const response = await dispatch(body);
    expect(response.status).toBe(400);
    expect((await json(response)).error?.code).toBe("bad_request");
  });

  it("répond 400 pour un JSON invalide et applique la garde d'accès", async () => {
    const { dispatch } = await setup();
    expect((await dispatch("{")).status).toBe(400);
    expect((await dispatch({ capacity: 1 }, { host: "evil.example" })).status).toBe(403);
    expect((await dispatch({ capacity: 1 }, { "content-type": "text/plain" })).status).toBe(415);
  });
});

describe("POST /api/tasks/reconcile", () => {
  const lostTask = {
    status: "in_progress",
    attempt: { id: ATTEMPT, claimedAt: NOW - 60_000 },
  } as const;

  it("déclare perdue une tâche en cours absente de la liste (200 { lost })", async () => {
    const { reconcile, uow } = await setup(lostTask);
    const response = await reconcile({ alive: [] });
    expect(response.status).toBe(200);
    expect(await json(response)).toEqual({ lost: [TASK] });
    expect(uow.snapshot().tasks[0]).toMatchObject({ status: "todo", failure: { kind: "lost" } });
    expect(uow.snapshot().activity).toMatchObject([{ kind: "task.lost", taskId: TASK }]);
  });

  it("laisse la tâche quand elle est vivante côté bridge", async () => {
    const { reconcile } = await setup(lostTask);
    const response = await reconcile({ alive: [{ taskId: TASK, attemptId: ATTEMPT }] });
    expect(await json(response)).toEqual({ lost: [] });
  });

  it.each([
    ["alive absent", {}],
    ["alive non tableau", { alive: "x" }],
    ["taskId non UUID", { alive: [{ taskId: "x", attemptId: ATTEMPT }] }],
    ["attemptId non UUID", { alive: [{ taskId: TASK, attemptId: "x" }] }],
    ["plus de 256 sessions", { alive: Array(257).fill({ taskId: TASK, attemptId: ATTEMPT }) }],
  ])("répond 400 pour %s", async (_label, body) => {
    const { reconcile } = await setup(lostTask);
    expect((await reconcile(body)).status).toBe(400);
  });

  it("applique la garde d'accès", async () => {
    const { reconcile } = await setup(lostTask);
    expect((await reconcile({ alive: [] }, { host: "evil.example" })).status).toBe(403);
  });
});
