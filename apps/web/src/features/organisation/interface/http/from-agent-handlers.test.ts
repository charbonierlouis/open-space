import { describe, expect, it } from "vitest";
import { MAX_TASKS_CREATED_PER_TASK, isAgentActionRefusalCode } from "@open-space/shared/domain";
import type { Id } from "@open-space/shared/domain";
import type { IdGenerator } from "../../application/ports";
import { FakeClock } from "../../../../testing/fake-clock";
import {
  agentFixture,
  officeFixture,
  taskFixture,
} from "../../../../testing/organisation-fixtures";
import { createTaskFromAgent, dispatchTasks, listTasks } from "./handlers";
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
  createTaskFromAgent(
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
    expect(outcome).toMatchObject({ status: "refused", code: "source_inactive" });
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
