import { describe, expect, it } from "vitest";
import { MAX_TASKS_CREATED_PER_TASK, isAgentActionRefusalCode } from "@open-space/shared/domain";
import type { Id } from "@open-space/shared/domain";
import type { IdGenerator } from "../../application/ports";
import { FakeClock } from "../../../../testing/fake-clock";
import {
  agentFixture,
  officeFixture,
  taskFixture,
  workflowFixture,
} from "../../../../testing/organisation-fixtures";
import {
  dispatchTasks,
  getWorkflowRun,
  listTasks,
  listWorkflows,
  performAgentAction,
} from "./handlers";
import { agentActionRequestSchema } from "./schemas";
import { createHttpWorld } from "./testing/http-world";

class UuidSequence implements IdGenerator {
  private counter = 0;
  newId(): Id {
    this.counter += 1;
    return `00000000-0000-4000-8000-${String(this.counter).padStart(12, "0")}`;
  }
}

const OFFICE = "10000000-0000-4000-8000-000000000001";
const OFFICE_2 = "10000000-0000-4000-8000-000000000011";
const AGENT = "10000000-0000-4000-8000-000000000002";
const BOB = "10000000-0000-4000-8000-000000000012";
const SOURCE = "10000000-0000-4000-8000-000000000003";
const ATTEMPT = "30000000-0000-4000-8000-000000000001";

async function setup() {
  const world = createHttpWorld({ ids: new UuidSequence(), clock: new FakeClock(100_000) });
  const uow = world.uowFor();
  await uow.run(async (tx) => {
    await tx.offices.save(officeFixture({ id: OFFICE, workingDirectory: "open-space" }));
    await tx.offices.save(
      officeFixture({
        id: OFFICE_2,
        name: "Marketing",
        slot: { x: 1, y: 0 },
        workingDirectory: "m",
      }),
    );
    await tx.agents.save(agentFixture({ id: AGENT, officeId: OFFICE }));
    await tx.agents.save(agentFixture({ id: BOB, name: "Bob", officeId: OFFICE_2 }));
    await tx.tasks.save(
      taskFixture({
        id: SOURCE,
        officeId: OFFICE,
        agentId: AGENT,
        status: "in_progress",
        attempt: { id: ATTEMPT, claimedAt: 5 },
      }),
    );
  });
  return { world, uow, deps: world.deps };
}

const body = (action: unknown = { kind: "create_task", title: "Relire" }, requestId = "req-1") => ({
  requestId,
  taskId: SOURCE,
  attemptId: ATTEMPT,
  agentId: AGENT,
  action,
});

const post = (deps: Awaited<ReturnType<typeof setup>>["deps"], payload: unknown) =>
  performAgentAction(
    new Request("http://localhost:3000/api/tasks/from-agent", {
      method: "POST",
      headers: { host: "localhost:3000", "content-type": "application/json" },
      body: typeof payload === "string" ? payload : JSON.stringify(payload),
    }),
    deps,
  );

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = async (response: Response) => (await response.json()) as Record<string, any>;

describe("schéma de la demande d'un agent", () => {
  it("accepte la demande relayée par l'onglet", () => {
    expect(agentActionRequestSchema.safeParse(body()).success).toBe(true);
    expect(
      agentActionRequestSchema.safeParse(
        body({
          kind: "create_task",
          title: "T",
          description: "d",
          agentId: BOB,
          officeId: OFFICE_2,
        }),
      ).success,
    ).toBe(true);
  });

  it.each([
    ["requestId hors motif", { ...body(), requestId: "a b" }],
    ["requestId vide", { ...body(), requestId: "" }],
    ["requestId trop long", { ...body(), requestId: "x".repeat(65) }],
    ["taskId non UUID", { ...body(), taskId: "x" }],
    ["clé inconnue", { ...body(), extra: 1 }],
    ["sorte inconnue", body({ kind: "delete_everything" })],
    ["clé inconnue dans l'action", body({ kind: "create_task", title: "T", extra: 1 })],
    ["titre absent", body({ kind: "create_task" })],
    ["agent cible non UUID", body({ kind: "create_task", title: "T", agentId: "x" })],
  ])("refuse %s", (_label, payload) => {
    expect(agentActionRequestSchema.safeParse(payload).success).toBe(false);
  });
});

describe("POST /api/tasks/from-agent", () => {
  it("crée la tâche et rend l'issue « done » (200)", async () => {
    const { deps, uow } = await setup();
    const response = await post(deps, body({ kind: "create_task", title: "Relire", agentId: BOB }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const outcome = await json(response);
    expect(outcome).toEqual({
      status: "done",
      result: {
        kind: "create_task",
        taskId: expect.any(String),
        taskStatus: "todo",
        officeId: OFFICE_2,
      },
    });
    const created = uow.snapshot().tasks.find((task) => task.id === outcome.result.taskId);
    expect(created).toMatchObject({
      agentId: BOB,
      createdByAgent: { agentId: AGENT, sourceTaskId: SOURCE, depth: 1, requestId: "req-1" },
    });
  });

  it("deux onglets : une seule tâche, la même issue", async () => {
    const { deps, uow } = await setup();
    const [first, second] = await Promise.all([post(deps, body()), post(deps, body())]);
    expect(await json(first)).toEqual(await json(second));
    expect(uow.snapshot().tasks.filter((t) => t.id !== SOURCE)).toHaveLength(1);
  });

  it("rend un refus du serveur en 200, avec un code connu et un message", async () => {
    const { deps, uow } = await setup();
    const response = await post(deps, body({ kind: "create_task", title: " " }));
    expect(response.status).toBe(200);
    const outcome = await json(response);
    expect(outcome.status).toBe("refused");
    expect(isAgentActionRefusalCode(outcome.code)).toBe(true);
    expect(outcome).toMatchObject({ code: "invalid_action" });
    expect(typeof outcome.message).toBe("string");
    expect(uow.snapshot().tasks).toHaveLength(1);
  });

  it("refuse la 6e création depuis la même tâche source (budget_exhausted)", async () => {
    const { deps } = await setup();
    for (let i = 0; i < MAX_TASKS_CREATED_PER_TASK; i += 1) {
      const outcome = await json(await post(deps, body(undefined, `req-${i}`)));
      expect(outcome.status).toBe("done");
    }
    expect(await json(await post(deps, body(undefined, "req-de-trop")))).toMatchObject({
      status: "refused",
      code: "budget_exhausted",
    });
  });

  it("refuse une demande forgée depuis une tâche à la profondeur maximale", async () => {
    const { deps, uow } = await setup();
    await uow.run((tx) =>
      tx.tasks.save(
        taskFixture({
          id: SOURCE,
          officeId: OFFICE,
          agentId: AGENT,
          status: "in_progress",
          attempt: { id: ATTEMPT, claimedAt: 5 },
          createdByAgent: { agentId: BOB, sourceTaskId: "x", depth: 2, requestId: "r0" },
        }),
      ),
    );
    expect(await json(await post(deps, body()))).toMatchObject({
      status: "refused",
      code: "depth_exceeded",
    });
  });

  it("400 sur un corps invalide, sans rien écrire", async () => {
    const { deps, uow } = await setup();
    expect((await post(deps, { ...body(), extra: 1 })).status).toBe(400);
    expect((await post(deps, "{pas du json")).status).toBe(400);
    expect(uow.snapshot().tasks).toHaveLength(1);
  });

  it("401 sans session", async () => {
    const { deps, world } = await setup();
    world.currentUser.signOut();
    expect((await post(deps, body())).status).toBe(401);
  });

  it("cloisonné : l'entreprise B ne crée rien depuis la tâche de A", async () => {
    const { deps, world, uow } = await setup();
    world.companyIdOf("user-b");
    world.currentUser.signIn("user-b");
    const outcome = await json(await post(deps, body()));
    expect(outcome).toMatchObject({ status: "refused", code: "unavailable" });
    expect(uow.snapshot().tasks).toHaveLength(1);
  });

  it("la tâche créée est listée avec sa trace, et part comme une tâche « à faire » (répartition)", async () => {
    const { deps } = await setup();
    const outcome = await json(
      await post(deps, body({ kind: "create_task", title: "Relire", agentId: BOB })),
    );
    const listed = await json(
      await listTasks(
        new Request("http://localhost:3000/api/tasks", { headers: { host: "localhost:3000" } }),
        deps,
      ),
    );
    expect(listed.tasks.find((t: { id: string }) => t.id === outcome.result.taskId)).toMatchObject({
      status: "todo",
      createdByAgent: { agentId: AGENT, sourceTaskId: SOURCE, depth: 1, requestId: "req-1" },
    });
    // La source est en cours : seule la tâche de Bob, libre, est réservée.
    const dispatched = await json(
      await dispatchTasks(
        new Request("http://localhost:3000/api/tasks/dispatch", {
          method: "POST",
          headers: { host: "localhost:3000", "content-type": "application/json" },
          body: JSON.stringify({ capacity: 4 }),
        }),
        deps,
      ),
    );
    expect(dispatched.assignments.map((a: { taskId: string }) => a.taskId)).toEqual([
      outcome.result.taskId,
    ]);
    // La tâche créée a la profondeur 1 : elle reçoit encore le contexte (budget entier).
    expect(dispatched.assignments[0].organisation).toMatchObject({
      sourceDepth: 1,
      remainingTaskCreations: MAX_TASKS_CREATED_PER_TASK,
    });
  });
});

const WF = "50000000-0000-4000-8000-000000000001";
const TARGET = "60000000-0000-4000-8000-000000000001";

/** Brouillon d'un agent : Bob rédige, l'agent source relit. */
const draftAction = (override: Record<string, unknown> = {}) => ({
  kind: "create_workflow",
  name: "Rédiger puis relire",
  description: "",
  startStepId: "write",
  maxLoops: 3,
  steps: [
    {
      id: "write",
      type: "work",
      title: "Rédiger",
      instructions: "Rédige.",
      agentId: BOB,
      next: { kind: "step", stepId: "review" },
    },
    {
      id: "review",
      type: "check",
      title: "Relire",
      instructions: "Relis.",
      agentId: AGENT,
      onOk: { kind: "end" },
      onKo: { kind: "step", stepId: "write" },
    },
  ],
  ...override,
});

describe("schéma de la demande : actions de workflow (#213)", () => {
  it("accepte une création de workflow, un lancement et une tâche lancée dans un workflow", () => {
    expect(agentActionRequestSchema.safeParse(body(draftAction())).success).toBe(true);
    expect(
      agentActionRequestSchema.safeParse(
        body({ kind: "start_workflow", workflowId: WF, taskId: TARGET }),
      ).success,
    ).toBe(true);
    expect(
      agentActionRequestSchema.safeParse(body({ kind: "create_task", title: "T", workflowId: WF }))
        .success,
    ).toBe(true);
  });

  it("laisse au domaine le jugement des valeurs : limite de tours hors bornes acceptée par la forme", () => {
    expect(agentActionRequestSchema.safeParse(body(draftAction({ maxLoops: 99 }))).success).toBe(
      true,
    );
  });

  it.each([
    ["clé inconnue dans le brouillon", draftAction({ extra: 1 })],
    ["étapes absentes", draftAction({ steps: undefined })],
    ["type d'étape inconnu", draftAction({ steps: [{ id: "a", type: "loop" }] })],
    [
      "suite mal formée",
      draftAction({
        steps: [
          {
            id: "a",
            type: "work",
            title: "A",
            instructions: "a",
            agentId: BOB,
            next: { kind: "boucle" },
          },
        ],
      }),
    ],
    ["lancement sans tâche", { kind: "start_workflow", workflowId: WF }],
  ])("refuse %s", (_label, action) => {
    expect(agentActionRequestSchema.safeParse(body(action)).success).toBe(false);
  });
});

describe("POST /api/tasks/from-agent : workflows (#213)", () => {
  /** Workflow de l'entreprise : Bob puis l'agent source ; et une tâche créée depuis la source. */
  const withWorkflow = async () => {
    const context = await setup();
    await context.uow.run(async (tx) => {
      await tx.workflows.save(
        workflowFixture({
          id: WF,
          steps: workflowFixture().steps.map((step, index) => ({
            ...step,
            agentId: index === 0 ? BOB : AGENT,
          })),
        }),
      );
      await tx.tasks.save(
        taskFixture({
          id: TARGET,
          officeId: OFFICE,
          agentId: null,
          status: "backlog",
          createdByAgent: { agentId: AGENT, sourceTaskId: SOURCE, depth: 1, requestId: "r-t" },
        }),
      );
    });
    return context;
  };

  it("crée un workflow et rend son identifiant (200)", async () => {
    const { deps, uow } = await setup();
    const response = await post(deps, body(draftAction()));
    expect(response.status).toBe(200);
    const outcome = await json(response);
    expect(outcome).toEqual({
      status: "done",
      result: { kind: "create_workflow", workflowId: expect.any(String) },
    });
    expect(uow.snapshot().workflows).toMatchObject([
      {
        id: outcome.result.workflowId,
        origin: "custom",
        createdByAgent: { agentId: AGENT, sourceTaskId: SOURCE, requestId: "req-1" },
      },
    ]);
  });

  it("rend le refus du domaine pour un brouillon invalide, sans rien créer", async () => {
    const { deps, uow } = await setup();
    const outcome = await json(await post(deps, body(draftAction({ maxLoops: 99 }))));
    expect(outcome).toMatchObject({ status: "refused", code: "invalid_action" });
    expect(outcome.message).toMatch(/^« maxLoops » : /);
    expect(uow.snapshot().workflows).toEqual([]);
  });

  it("deux onglets : un seul workflow créé, la même issue", async () => {
    const { deps, uow } = await setup();
    const [first, second] = await Promise.all([
      post(deps, body(draftAction())),
      post(deps, body(draftAction())),
    ]);
    expect(await json(first)).toEqual(await json(second));
    expect(uow.snapshot().workflows).toHaveLength(1);
  });

  it("lance le workflow sur la tâche créée depuis la source", async () => {
    const { deps, uow } = await withWorkflow();
    const outcome = await json(
      await post(deps, body({ kind: "start_workflow", workflowId: WF, taskId: TARGET })),
    );
    expect(outcome).toEqual({
      status: "done",
      result: {
        kind: "start_workflow",
        taskId: TARGET,
        workflowId: WF,
        runId: expect.any(String),
        agentId: BOB,
      },
    });
    expect(uow.snapshot().tasks.find((t) => t.id === TARGET)).toMatchObject({
      status: "in_progress",
      agentId: BOB,
    });
    expect(uow.snapshot().workflowRuns).toMatchObject([
      { taskId: TARGET, startedByAgent: { agentId: AGENT, sourceTaskId: SOURCE } },
    ]);
  });

  it("refuse le lancement sur la tâche en cours de l'agent (task_not_launchable)", async () => {
    const { deps } = await withWorkflow();
    expect(
      await json(
        await post(deps, body({ kind: "start_workflow", workflowId: WF, taskId: SOURCE })),
      ),
    ).toMatchObject({ status: "refused", code: "task_not_launchable" });
  });

  it.each([
    ["workflow par défaut", "dev-reviewed-tested", "workflow_not_launchable"],
    ["identifiant de workflow inventé", "w1", "unknown_workflow"],
  ])("lancement : %s rendu en issue 200 avec son vrai motif", async (_label, workflowId, code) => {
    const { deps } = await withWorkflow();
    const response = await post(deps, body({ kind: "start_workflow", workflowId, taskId: TARGET }));
    expect(response.status).toBe(200);
    expect(await json(response)).toMatchObject({ status: "refused", code });
  });

  it("lancement : tâche cible mal formée rendue en issue 200 (task_not_launchable)", async () => {
    const { deps } = await withWorkflow();
    const response = await post(
      deps,
      body({ kind: "start_workflow", workflowId: WF, taskId: "t1" }),
    );
    expect(response.status).toBe(200);
    expect(await json(response)).toMatchObject({ status: "refused", code: "task_not_launchable" });
  });

  it.each([
    ["workflow par défaut", "dev-reviewed-tested", "workflow_not_launchable"],
    ["identifiant de workflow inventé", "w1", "unknown_workflow"],
  ])(
    "tâche lancée : %s rendu en issue 200, aucune tâche créée",
    async (_label, workflowId, code) => {
      const { deps, uow } = await withWorkflow();
      const before = uow.snapshot().tasks.length;
      const response = await post(deps, body({ kind: "create_task", title: "Texte", workflowId }));
      expect(response.status).toBe(200);
      expect(await json(response)).toMatchObject({ status: "refused", code });
      expect(uow.snapshot().tasks).toHaveLength(before);
    },
  );

  it("crée la tâche et la lance dans le workflow en une fois", async () => {
    const { deps, uow } = await withWorkflow();
    const outcome = await json(
      await post(deps, body({ kind: "create_task", title: "Texte", workflowId: WF })),
    );
    expect(outcome).toMatchObject({
      status: "done",
      result: {
        kind: "create_task",
        taskStatus: "in_progress",
        officeId: OFFICE_2,
        workflowRun: { workflowId: WF, agentId: BOB, runId: expect.any(String) },
      },
    });
    expect(uow.snapshot().workflowRuns).toHaveLength(1);
  });

  it("le workflow créé est listé avec sa trace, l'exécution lancée aussi", async () => {
    const { deps } = await withWorkflow();
    await post(deps, body(draftAction()));
    await post(deps, body({ kind: "start_workflow", workflowId: WF, taskId: TARGET }, "req-2"));
    const list = await json(
      await listWorkflows(
        new Request("http://localhost:3000/api/workflows", { headers: { host: "localhost:3000" } }),
        deps,
      ),
    );
    const custom = list.workflows.filter((w: { origin: string }) => w.origin === "custom");
    expect(custom.find((w: { id: string }) => w.id === WF)).toMatchObject({ createdByAgent: null });
    expect(custom.find((w: { id: string }) => w.id !== WF)).toMatchObject({
      createdByAgent: { agentId: AGENT, sourceTaskId: SOURCE, requestId: "req-1" },
    });
    const run = await json(
      await getWorkflowRun(
        new Request(`http://localhost:3000/api/tasks/${TARGET}/workflow`, {
          headers: { host: "localhost:3000" },
        }),
        deps,
        { taskId: TARGET },
      ),
    );
    expect(run.run).toMatchObject({
      startedByAgent: { agentId: AGENT, sourceTaskId: SOURCE, requestId: "req-2" },
    });
  });

  it("cloisonné : l'entreprise B ne lance pas le workflow de A", async () => {
    const { deps, world, uow } = await withWorkflow();
    world.companyIdOf("user-b");
    world.currentUser.signIn("user-b");
    const outcome = await json(
      await post(deps, body({ kind: "start_workflow", workflowId: WF, taskId: TARGET })),
    );
    expect(outcome).toMatchObject({ status: "refused", code: "unavailable" });
    expect(uow.snapshot().workflowRuns).toEqual([]);
  });

  it("accepte un brouillon de la taille maximale du protocole (entrée de 64 Kio plus l'enveloppe)", async () => {
    const { deps } = await setup();
    const steps = Array.from({ length: 20 }, (_, n) => ({
      id: `s${n}`,
      type: "work",
      title: `Étape ${n}`,
      instructions: "x".repeat(3200),
      agentId: BOB,
      next: n === 19 ? { kind: "end" } : { kind: "step", stepId: `s${n + 1}` },
    }));
    const payload = body(draftAction({ steps, startStepId: "s0" }));
    expect(JSON.stringify(payload).length).toBeGreaterThan(60 * 1024);
    const response = await post(deps, { ...payload, requestId: "x".repeat(64) });
    expect(response.status).toBe(200);
    expect(await json(response)).toMatchObject({ status: "done" });
  });

  it("refuse (413) un corps qui dépasse l'entrée maximale d'un brouillon et son enveloppe", async () => {
    const { deps } = await setup();
    const huge = body(draftAction({ description: "x".repeat(70 * 1024) }));
    expect((await post(deps, huge)).status).toBe(413);
  });

  it("le workflow créé figure au catalogue de la prochaine répartition, budgets décomptés", async () => {
    const { deps } = await setup();
    await post(deps, body(draftAction()));
    // La source est en cours : une tâche de Bob « à faire » part, avec le catalogue de l'entreprise.
    await post(deps, body({ kind: "create_task", title: "Relire", agentId: BOB }, "req-2"));
    const dispatched = await json(
      await dispatchTasks(
        new Request("http://localhost:3000/api/tasks/dispatch", {
          method: "POST",
          headers: { host: "localhost:3000", "content-type": "application/json" },
          body: JSON.stringify({ capacity: 4 }),
        }),
        deps,
      ),
    );
    expect(dispatched.assignments[0].organisation.workflows).toMatchObject({
      catalog: [{ name: "Rédiger puis relire", stepCount: 2, needsRepair: false }],
      truncated: false,
      remainingWorkflowCreations: 2,
      remainingWorkflowStarts: 5,
    });
  });
});
