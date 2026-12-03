import { describe, expect, it } from "vitest";
import type { Id } from "@open-space/shared/domain";
import { FakeClock } from "../../../../testing/fake-clock";
import {
  agentFixture,
  officeFixture,
  taskFixture,
} from "../../../../testing/organisation-fixtures";
import type { IdGenerator } from "../../application/ports";
import { TOO_MANY_LOOPS_MESSAGE } from "../../domain/workflow-run";
import * as handlers from "./handlers";
import { createHttpWorld } from "./testing/http-world";
import { workflowRunStartSchema } from "./schemas";

class UuidSequence implements IdGenerator {
  private counter = 0;
  newId(): Id {
    this.counter += 1;
    return `00000000-0000-4000-8000-${String(this.counter).padStart(12, "0")}`;
  }
}

const OFFICE = "10000000-0000-4000-8000-000000000001";
const TASK = "10000000-0000-4000-8000-000000000003";
const UNKNOWN = "20000000-0000-4000-8000-000000000000";
const agentId = (n: number) => `10000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;
const [DEV, REV, SEC, QA] = [1, 2, 3, 4].map(agentId) as [Id, Id, Id, Id];
const ASSIGNMENTS = {
  developer: DEV,
  reviewer: REV,
  "security-reviewer": SEC,
  "qa-tester": QA,
};

const call = (method: string, path: string, body?: unknown) =>
  new Request(`http://localhost:3000${path}`, {
    method,
    headers: {
      host: "localhost:3000",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = async (response: Response) => (await response.json()) as Record<string, any>;

async function setup() {
  const world = createHttpWorld({ ids: new UuidSequence(), clock: new FakeClock(100_000) });
  await world.uowFor().run(async (tx) => {
    await tx.offices.save(officeFixture({ id: OFFICE, workingDirectory: "open-space" }));
    for (const [index, id] of [DEV, REV, SEC, QA].entries()) {
      await tx.agents.save(agentFixture({ id, name: `Agent ${index}`, officeId: OFFICE }));
    }
    await tx.tasks.save(
      taskFixture({
        id: TASK,
        officeId: OFFICE,
        agentId: null,
        status: "backlog",
        title: "Bouton",
      }),
    );
  });
  const path = `/api/tasks/${TASK}/workflow`;
  const params = { taskId: TASK };
  const start = (body: unknown = { workflowId: "dev-reviewed-tested", assignments: ASSIGNMENTS }) =>
    handlers.startWorkflowRun(call("POST", path, body), world.deps, params);
  const get = () => handlers.getWorkflowRun(call("GET", path), world.deps, params);
  const retry = () =>
    handlers.retryWorkflowRun(call("POST", `${path}/retry`, {}), world.deps, params);
  const stop = () => handlers.stopWorkflowRun(call("POST", `${path}/stop`, {}), world.deps, params);
  const dispatch = async () =>
    (
      await json(
        await handlers.dispatchTasks(
          call("POST", "/api/tasks/dispatch", { capacity: 5 }),
          world.deps,
        ),
      )
    ).assignments as Array<{
      attemptId: string;
      agent: { id: string };
      stepKind?: string;
      prompt: string;
    }>;
  const relay = (event: object) =>
    handlers.relayBridgeEvent(call("POST", "/api/bridge-events", event), world.deps);
  return { world, path, start, get, retry, stop, dispatch, relay };
}

const USAGE = {
  inputTokens: 1,
  outputTokens: 1,
  cacheReadInputTokens: 0,
  cacheCreationInputTokens: 0,
  costUsd: 0,
  durationMs: 1,
  numTurns: 1,
};

describe("POST /api/tasks/:id/workflow", () => {
  it("lance le workflow : 201, Location, exécution décrite sans données internes", async () => {
    const s = await setup();
    const response = await s.start();
    expect(response.status).toBe(201);
    expect(response.headers.get("location")).toBe(s.path);
    const { run } = await json(response);
    expect(run).toMatchObject({
      taskId: TASK,
      workflowId: "dev-reviewed-tested",
      status: "running",
      stopReason: null,
      stopMessage: null,
      pauseMessage: null,
      currentStepId: "develop",
      awaitingDispatch: true,
      loops: 0,
      maxLoops: 3,
      assignments: ASSIGNMENTS,
      history: [],
    });
    expect(run.steps).toHaveLength(7);
    expect(Object.keys(run).sort()).toEqual(
      [
        "assignments",
        "awaitingDispatch",
        "createdAt",
        "currentStepId",
        "history",
        "id",
        "loops",
        "maxLoops",
        "pauseMessage",
        "status",
        "steps",
        "stopMessage",
        "stopReason",
        "taskId",
        "updatedAt",
        "workflowId",
      ].sort(),
    );
    const task = await json(
      await handlers.getTask(call("GET", `/api/tasks/${TASK}`), s.world.deps, { taskId: TASK }),
    );
    expect(task.task).toMatchObject({ status: "in_progress", agentId: DEV });
  });

  it("refuse un second workflow actif (409) sans rien changer", async () => {
    const s = await setup();
    await s.start();
    const again = await s.start();
    expect(again.status).toBe(409);
    expect((await json(again)).error.code).toBe("workflow_run_active");
  });

  it("affectation incomplète ou inconnue : 422 avec le champ ; workflow inconnu : 422", async () => {
    const s = await setup();
    const incomplete = await s.start({
      workflowId: "dev-reviewed-tested",
      assignments: { developer: DEV },
    });
    expect(incomplete.status).toBe(422);
    expect((await json(incomplete)).error).toMatchObject({ code: "invalid" });
    const unknownAgent = await s.start({
      workflowId: "dev-reviewed-tested",
      assignments: { ...ASSIGNMENTS, developer: UNKNOWN },
    });
    expect(unknownAgent.status).toBe(422);
    expect((await json(unknownAgent)).error).toMatchObject({
      code: "unknown_reference",
      field: "assignments.developer",
    });
    const unknownWorkflow = await s.start({ workflowId: UNKNOWN, assignments: ASSIGNMENTS });
    expect(unknownWorkflow.status).toBe(422);
    expect((await json(unknownWorkflow)).error).toMatchObject({ field: "workflowId" });
  });

  it("forme invalide : 400 (clé en trop, identifiants mal formés, corps absent)", async () => {
    const s = await setup();
    for (const body of [
      { workflowId: "dev-reviewed-tested", assignments: ASSIGNMENTS, extra: 1 },
      { workflowId: "dev-reviewed-tested", assignments: { developer: "pas-un-uuid" } },
      { workflowId: "pas un identifiant", assignments: ASSIGNMENTS },
      { assignments: ASSIGNMENTS },
      { workflowId: "dev-reviewed-tested" },
      [],
    ]) {
      expect((await s.start(body)).status, JSON.stringify(body)).toBe(400);
    }
  });

  it("tâche inconnue ou identifiant mal formé : 404", async () => {
    const s = await setup();
    const body = { workflowId: "dev-reviewed-tested", assignments: ASSIGNMENTS };
    expect(
      (
        await handlers.startWorkflowRun(call("POST", "/x", body), s.world.deps, {
          taskId: UNKNOWN,
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await handlers.startWorkflowRun(call("POST", "/x", body), s.world.deps, {
          taskId: "pas-un-uuid",
        })
      ).status,
    ).toBe(404);
  });
});

describe("retry et stop : corps", () => {
  it("refusent une clé en trop (400)", async () => {
    const s = await setup();
    for (const handler of [handlers.retryWorkflowRun, handlers.stopWorkflowRun]) {
      const response = await handler(call("POST", `${s.path}/x`, { force: true }), s.world.deps, {
        taskId: TASK,
      });
      expect(response.status).toBe(400);
    }
  });
});

describe("schéma de lancement", () => {
  it("borne le nombre de rôles et la longueur des noms de rôle", () => {
    const roles = Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`r${i}`, DEV]));
    expect(workflowRunStartSchema.safeParse({ workflowId: "x", assignments: roles }).success).toBe(
      false,
    );
    expect(
      workflowRunStartSchema.safeParse({
        workflowId: "dev-reviewed",
        assignments: { ["r".repeat(65)]: DEV },
      }).success,
    ).toBe(false);
  });
});

describe("GET /api/tasks/:id/workflow", () => {
  it("404 sans exécution, puis l'exécution active", async () => {
    const s = await setup();
    expect((await s.get()).status).toBe(404);
    await s.start();
    const response = await s.get();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect((await json(response)).run.status).toBe("running");
  });
});

describe("exécution de bout en bout par l'API (répartition, relais, pause, reprise, arrêt)", () => {
  it("décrit l'historique et suit l'étape courante", async () => {
    const s = await setup();
    await s.start();
    const [assignment] = await s.dispatch();
    expect(assignment).toMatchObject({ agent: { id: DEV }, stepKind: "work" });
    expect(assignment?.prompt).toContain("Consignes de l'étape");
    const running = (await json(await s.get())).run;
    expect(running.awaitingDispatch).toBe(false);
    expect(running.history).toEqual([
      expect.objectContaining({ stepId: "develop", agentId: DEV, issue: "running", verdict: null }),
    ]);
    const relayed = await s.relay({
      type: "task.completed",
      taskId: TASK,
      agentId: DEV,
      attemptId: assignment?.attemptId,
      result: "Code",
      truncated: false,
      usage: USAGE,
    });
    expect((await json(relayed)).outcome).toBe("applied");
    const after = (await json(await s.get())).run;
    expect(after).toMatchObject({ currentStepId: "review", awaitingDispatch: true });
    expect(after.history[0]).toMatchObject({ issue: "ok", result: "Code" });
    const [review] = await s.dispatch();
    expect(review).toMatchObject({ agent: { id: REV }, stepKind: "check" });
    // Rejeu : ignoré.
    const replay = await s.relay({
      type: "task.completed",
      taskId: TASK,
      agentId: DEV,
      attemptId: assignment?.attemptId,
      result: "Code",
      truncated: false,
      usage: USAGE,
    });
    expect((await json(replay)).outcome).toBe("ignored");
  });

  it("un contrôle sans verdict relayé est un KO ; au-delà de la limite : arrêt, motif exposé", async () => {
    const s = await setup();
    await s.world.uowFor().run((tx) =>
      tx.workflows.save({
        id: "30000000-0000-4000-8000-0000000000aa",
        origin: "custom",
        name: "Court",
        description: "",
        startStepId: "write",
        maxLoops: 1,
        createdAt: 1,
        updatedAt: 1,
        steps: [
          {
            id: "write",
            type: "work",
            title: "Écrire",
            instructions: "i",
            role: "developer",
            next: { kind: "step", stepId: "check" },
          },
          {
            id: "check",
            type: "check",
            title: "Relire",
            instructions: "i",
            role: "reviewer",
            onOk: { kind: "end" },
            onKo: { kind: "step", stepId: "write" },
          },
        ],
      }),
    );
    await s.start({
      workflowId: "30000000-0000-4000-8000-0000000000aa",
      assignments: { developer: DEV, reviewer: REV },
    });
    const finish = async () => {
      const [a] = await s.dispatch();
      await s.relay({
        type: "task.completed",
        taskId: TASK,
        agentId: a?.agent.id,
        attemptId: a?.attemptId,
        result: "r",
        truncated: false,
        usage: USAGE,
      });
    };
    for (let i = 0; i < 4; i += 1) await finish();
    const { run } = await json(await s.get());
    expect(run).toMatchObject({
      status: "stopped",
      stopReason: "too_many_loops",
      stopMessage: TOO_MANY_LOOPS_MESSAGE,
      loops: 2,
    });
    const task = await json(
      await handlers.getTask(call("GET", `/api/tasks/${TASK}`), s.world.deps, { taskId: TASK }),
    );
    expect(task.task.status).toBe("review");
  });

  it("échec relayé : pause ; relancer puis arrêter par l'API", async () => {
    const s = await setup();
    await s.start();
    expect((await s.retry()).status).toBe(409);
    const [a] = await s.dispatch();
    expect((await s.stop()).status).toBe(409);
    await s.relay({
      type: "task.failed",
      taskId: TASK,
      agentId: DEV,
      attemptId: a?.attemptId,
      reason: "interrupted",
      message: "Interrompue.",
    });
    const paused = (await json(await s.get())).run;
    expect(paused).toMatchObject({ status: "paused", pauseMessage: "Interrompue." });
    expect(paused.history[0]).toMatchObject({ issue: "failed", failure: "Interrompue." });

    const retried = await s.retry();
    expect(retried.status).toBe(200);
    expect((await json(retried)).run).toMatchObject({ status: "running", awaitingDispatch: true });
    const [b] = await s.dispatch();
    expect(b?.attemptId).not.toBe(a?.attemptId);
    await s.relay({
      type: "task.rejected",
      taskId: TASK,
      agentId: DEV,
      attemptId: b?.attemptId,
      reason: "agent_busy",
      message: "Occupé.",
    });
    const stopped = await s.stop();
    expect(stopped.status).toBe(200);
    expect((await json(stopped)).run).toMatchObject({ status: "stopped", stopReason: "user" });
    const task = await json(
      await handlers.getTask(call("GET", `/api/tasks/${TASK}`), s.world.deps, { taskId: TASK }),
    );
    expect(task.task.status).toBe("review");
  });

  it("retry et stop sur une tâche sans workflow : 404", async () => {
    const s = await setup();
    expect((await s.retry()).status).toBe(404);
    expect((await s.stop()).status).toBe(404);
  });
});
