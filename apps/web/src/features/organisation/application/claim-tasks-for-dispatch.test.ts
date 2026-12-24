import { describe, expect, it } from "vitest";
import {
  agentFixture,
  officeFixture,
  taskFixture,
  toolFixture,
  workflowFixture,
} from "../../../testing/organisation-fixtures";
import { recordLocks } from "../../../testing/lock-recorder";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { DISPATCH_LEASE_MS } from "../domain/task";
import { stepLaunched } from "../domain/workflow-run";
import { ClaimTasksForDispatch } from "./claim-tasks-for-dispatch";
import { StartWorkflowRun } from "./start-workflow-run";

const setup = async (tasks = [taskFixture()]) => {
  const world = createOrganisationWorld();
  await world.put({
    offices: [officeFixture({ workingDirectory: "open-space" })],
    agents: [agentFixture({ id: "agent-1" }), agentFixture({ id: "agent-2", name: "Bob" })],
    tasks,
  });
  return world;
};

const assignments = async (world: Awaited<ReturnType<typeof setup>>, capacity = 5) => {
  const result = await new ClaimTasksForDispatch(...world.deps).execute(capacity);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

describe("ClaimTasksForDispatch : bureau sans projet (#138)", () => {
  it("ne réserve ni n'envoie jamais une tâche d'un bureau sans projet", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture({ workingDirectory: "" })],
      agents: [agentFixture({ id: "agent-1" })],
      tasks: [taskFixture()],
    });
    expect(await assignments(world as Awaited<ReturnType<typeof setup>>)).toEqual([]);
    expect(world.uow.snapshot().tasks[0]).toMatchObject({ status: "todo", attempt: null });
  });

  it("la tâche part dès que le bureau a un projet", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture({ workingDirectory: "" })],
      agents: [agentFixture({ id: "agent-1" })],
      tasks: [taskFixture()],
    });
    await world.put({ offices: [officeFixture({ workingDirectory: "boutique" })] });
    const [assignment] = await assignments(world as Awaited<ReturnType<typeof setup>>);
    expect(assignment).toMatchObject({ taskId: "task-1", workingDirectory: "boutique" });
  });
});

describe("ClaimTasksForDispatch : étape de workflow dans un bureau sans projet (#138)", () => {
  // Test de caractérisation : le comportement existe déjà (la sélection voit l'étape comme une tâche à faire).
  const setupWorkflow = async (workingDirectory: string) => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture({ id: "office-1", workingDirectory })],
      agents: [agentFixture({ id: "agent-1", officeId: "office-1" })],
      tasks: [taskFixture({ id: "task-1", agentId: null, status: "backlog" })],
    });
    const workflow = workflowFixture({ id: "wf-1" });
    await world.uow.run((tx) =>
      tx.workflows.save({
        ...workflow,
        steps: workflow.steps.map((step) => ({ ...step, agentId: "agent-1" })),
      }),
    );
    const started = await new StartWorkflowRun(...world.deps).execute("task-1", {
      workflowId: "wf-1",
    });
    if (!started.ok) throw new Error(started.error.message);
    return world;
  };

  it("n'est pas réservée tant que le bureau n'a pas de projet", async () => {
    const world = await setupWorkflow("");
    expect(await assignments(world as Awaited<ReturnType<typeof setup>>)).toEqual([]);
    expect(world.uow.snapshot().tasks[0]).toMatchObject({ status: "in_progress", attempt: null });
  });

  it("part dès que le projet est choisi", async () => {
    const world = await setupWorkflow("");
    await world.put({ offices: [officeFixture({ id: "office-1", workingDirectory: "boutique" })] });
    const [assignment] = await assignments(world as Awaited<ReturnType<typeof setup>>);
    expect(assignment).toMatchObject({ taskId: "task-1", workingDirectory: "boutique" });
  });
});

describe("ClaimTasksForDispatch", () => {
  it("réserve la tâche (tentative + date du serveur) et renvoie l'affectation", async () => {
    const world = await setup([taskFixture({ title: "Écrire", description: "Détails" })]);
    const [assignment] = await assignments(world);
    expect(assignment).toMatchObject({
      taskId: "task-1",
      agent: { id: "agent-1", name: "Ada" },
      workingDirectory: "open-space",
      prompt: "Écrire\n\nDétails",
    });
    const attempt = world.uow.snapshot().tasks[0]?.attempt;
    expect(attempt).toEqual({ id: assignment?.attemptId, claimedAt: 1_000 });
    expect(world.uow.snapshot().tasks[0]).toMatchObject({ status: "todo" });
  });

  it("pose le verrou de répartition avant toute lecture, puis verrouille les tâches choisies", async () => {
    const world = await setup();
    const locks: string[] = [];
    await new ClaimTasksForDispatch(recordLocks(world.uow, locks), world.ids, world.clock).execute(
      5,
    );
    expect(locks).toEqual(["dispatch", "task:task-1"]);
  });

  it("ne renvoie rien tant que la réservation est active, puis reprend la tâche une fois expirée", async () => {
    const world = await setup();
    const first = await assignments(world);
    expect(first).toHaveLength(1);
    expect(await assignments(world)).toEqual([]);
    world.clock.advance(DISPATCH_LEASE_MS);
    const [retry] = await assignments(world);
    expect(retry?.attemptId).not.toBe(first[0]?.attemptId);
  });

  it("deux réservations concurrentes : une seule réussit", async () => {
    const world = await setup();
    const claim = new ClaimTasksForDispatch(...world.deps);
    const [a, b] = await Promise.all([claim.execute(5), claim.execute(5)]);
    const counts = [a, b].map((r) => (r.ok ? r.value.length : -1)).sort();
    expect(counts).toEqual([0, 1]);
  });

  it("respecte la capacité et une seule tâche par agent", async () => {
    const world = await setup([
      taskFixture({ id: "t1", agentId: "agent-1", createdAt: 1 }),
      taskFixture({ id: "t2", agentId: "agent-1", createdAt: 2 }),
      taskFixture({ id: "t3", agentId: "agent-2", createdAt: 3 }),
    ]);
    expect((await assignments(world, 1)).map((a) => a.taskId)).toEqual(["t1"]);
    const rest = await assignments(world, 5);
    expect(rest.map((a) => a.taskId)).toEqual(["t3"]);
  });

  it("déduit les tâches déjà en cours de la capacité", async () => {
    const world = await setup([
      taskFixture({ id: "t1", agentId: "agent-1", status: "in_progress" }),
      taskFixture({ id: "t2", agentId: "agent-2" }),
    ]);
    expect(await assignments(world, 1)).toEqual([]);
    expect(await assignments(world, 2)).toHaveLength(1);
  });

  it("écarte les tâches en échec bloquant, sans agent ou dont le bureau est inconnu", async () => {
    const world = await setup([
      taskFixture({
        id: "t1",
        failure: { kind: "failed", reason: "max_turns", message: "m" },
      }),
      taskFixture({ id: "t2", agentId: null }),
    ]);
    expect(await assignments(world)).toEqual([]);
  });

  it("n'écrit rien quand il n'y a rien à répartir", async () => {
    const world = await setup([taskFixture({ status: "review" })]);
    expect(await assignments(world)).toEqual([]);
    expect(world.uow.snapshot().tasks[0]?.attempt).toBeNull();
  });

  it("saute une tâche qui n'est plus répartissable une fois verrouillée", async () => {
    const world = await setup();
    const racing = {
      run: <T>(work: Parameters<typeof world.uow.run<T>>[0]) =>
        world.uow.run((tx) =>
          work({
            ...tx,
            tasks: {
              ...tx.tasks,
              getForUpdate: async (id) => {
                const task = await tx.tasks.getForUpdate(id);
                return task && { ...task, status: "review" };
              },
            },
          }),
        ),
    };
    const result = await new ClaimTasksForDispatch(racing, world.ids, world.clock).execute(5);
    expect(result).toEqual({ ok: true, value: [] });
    expect(world.uow.snapshot().tasks[0]?.attempt).toBeNull();
  });

  it("saute une tâche supprimée entre la lecture et le verrou", async () => {
    const world = await setup();
    const racing = {
      run: <T>(work: Parameters<typeof world.uow.run<T>>[0]) =>
        world.uow.run((tx) =>
          work({ ...tx, tasks: { ...tx.tasks, getForUpdate: async () => null } }),
        ),
    };
    expect(await new ClaimTasksForDispatch(racing, world.ids, world.clock).execute(5)).toEqual({
      ok: true,
      value: [],
    });
  });
});

describe("ClaimTasksForDispatch : le CEO ne travaille pas (#87)", () => {
  it("ne réserve pas une tâche attribuée au CEO : elle reste à faire, sans tentative", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture({ id: "office-ceo", kind: "ceo", workingDirectory: "", seats: 6 })],
      agents: [
        agentFixture({ id: "agent-ceo", kind: "ceo", officeId: "office-ceo", allowedTools: [] }),
      ],
      tasks: [taskFixture({ id: "t-ceo", officeId: "office-ceo", agentId: "agent-ceo" })],
    });
    expect(await assignments(world)).toEqual([]);
    expect(world.uow.snapshot().tasks[0]).toMatchObject({ status: "todo", attempt: null });
  });

  it("réserve toujours les tâches des autres agents", async () => {
    const world = await setup([taskFixture()]);
    await world.put({
      offices: [
        officeFixture({
          id: "office-ceo",
          kind: "ceo",
          workingDirectory: "",
          seats: 6,
          slot: { x: 1, y: 0 },
        }),
      ],
      agents: [
        agentFixture({ id: "agent-ceo", kind: "ceo", officeId: "office-ceo", allowedTools: [] }),
      ],
      tasks: [
        taskFixture({ id: "t-ceo", officeId: "office-ceo", agentId: "agent-ceo", createdAt: 0 }),
      ],
    });
    expect((await assignments(world)).map((a) => a.taskId)).toEqual(["task-1"]);
  });
});

describe("ClaimTasksForDispatch : outils effectifs (#116)", () => {
  const docs = toolFixture({ id: "docs" });
  const browser = toolFixture({ id: "browser", kind: "browser", name: "Navigateur" });
  const explicit = (...toolIds: string[]) => ({ mode: "explicit" as const, toolIds });

  it("ajoute à l'affectation les outils effectifs de l'agent (entreprise ∩ bureau ∩ agent)", async () => {
    const world = createOrganisationWorld();
    await world.put({
      tools: [docs, browser, toolFixture({ id: "autre" })],
      offices: [officeFixture({ toolAccess: explicit("docs", "browser") })],
      agents: [agentFixture({ toolAccess: explicit("browser", "autre") })],
      tasks: [taskFixture()],
    });
    const [assignment] = await assignments(world);
    expect(assignment?.tools).toEqual([browser]);
  });

  it("tout en inherit : tous les outils de l'entreprise, chaque agent selon son accès", async () => {
    const world = createOrganisationWorld();
    await world.put({
      tools: [docs, browser],
      offices: [officeFixture()],
      agents: [
        agentFixture({ id: "agent-1" }),
        agentFixture({ id: "agent-2", name: "Bob", toolAccess: explicit("docs") }),
      ],
      tasks: [
        taskFixture({ id: "t1", agentId: "agent-1" }),
        taskFixture({ id: "t2", agentId: "agent-2", createdAt: 2 }),
      ],
    });
    const byTask = new Map((await assignments(world)).map((a) => [a.taskId, a.tools]));
    expect(byTask.get("t1")).toEqual([docs, browser].sort((x, y) => (x.id < y.id ? -1 : 1)));
    expect(byTask.get("t2")).toEqual([docs]);
  });

  it("sans outil dans l'entreprise : liste vide", async () => {
    const world = await setup();
    const [assignment] = await assignments(world);
    expect(assignment?.tools).toEqual([]);
  });

  it("ne porte que des champs d'outil : aucun secret n'existe dans l'affectation", async () => {
    const world = createOrganisationWorld();
    await world.put({
      tools: [docs],
      offices: [officeFixture()],
      agents: [agentFixture()],
      tasks: [taskFixture()],
    });
    const [assignment] = await assignments(world);
    expect(JSON.stringify(assignment?.tools)).not.toMatch(/token|secret|password|header|env/i);
  });
});

describe("ClaimTasksForDispatch : étape réservée jamais démarrée (#465)", () => {
  /** Une étape réservée par une première répartition ; la tâche `task-1` est « En cours ». */
  const reserved = async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture({ id: "office-1", workingDirectory: "boutique" })],
      agents: [agentFixture({ id: "agent-1", officeId: "office-1" })],
      tasks: [taskFixture({ id: "task-1", agentId: null, status: "backlog" })],
    });
    const workflow = workflowFixture({ id: "wf-1" });
    await world.uow.run((tx) =>
      tx.workflows.save({
        ...workflow,
        steps: workflow.steps.map((step) => ({ ...step, agentId: "agent-1" })),
      }),
    );
    const started = await new StartWorkflowRun(...world.deps).execute("task-1", {
      workflowId: "wf-1",
    });
    if (!started.ok) throw new Error(started.error.message);
    const claim = async (alive?: readonly { taskId: string; attemptId: string }[]) => {
      const result = await new ClaimTasksForDispatch(...world.deps).execute(5, alive);
      if (!result.ok) throw new Error(result.error.message);
      return result.value;
    };
    const [first] = await claim();
    const run = () => world.uow.snapshot().workflowRuns[0]!;
    return { world, claim, run, attemptId: first!.attemptId };
  };

  it("expirée et absente de `alive` : libérée puis réservée sous une nouvelle tentative", async () => {
    const s = await reserved();
    s.world.clock.advance(DISPATCH_LEASE_MS);
    const [next] = await s.claim([]);
    expect(next).toMatchObject({ taskId: "task-1" });
    expect(next!.attemptId).not.toBe(s.attemptId);
    expect(s.run().currentAttemptId).toBe(next!.attemptId);
    expect(s.run().history.map((record) => record.attemptId)).toEqual([next!.attemptId]);
  });

  const untouched = async (s: Awaited<ReturnType<typeof reserved>>, claimed: unknown) => {
    expect(claimed).toEqual([]);
    expect(s.run()).toMatchObject({ status: "running", currentAttemptId: s.attemptId });
  };

  it("réservation encore valide : intacte", async () => {
    const s = await reserved();
    s.world.clock.advance(DISPATCH_LEASE_MS - 1);
    await untouched(s, await s.claim([]));
  });

  it("étape démarrée : intacte", async () => {
    const s = await reserved();
    const run = s.run();
    await s.world.uow.run((tx) =>
      tx.workflowRuns.save(
        stepLaunched(run, { attemptId: s.attemptId, agentId: "agent-1" }, 1)!,
      ),
    );
    s.world.clock.advance(DISPATCH_LEASE_MS * 10);
    await untouched(s, await s.claim([]));
  });

  it("tentative présente dans `alive` : intacte", async () => {
    const s = await reserved();
    s.world.clock.advance(DISPATCH_LEASE_MS);
    await untouched(s, await s.claim([{ taskId: "task-1", attemptId: s.attemptId }]));
  });

  it("`alive` absent (ancien onglet) : intacte", async () => {
    const s = await reserved();
    s.world.clock.advance(DISPATCH_LEASE_MS);
    await untouched(s, await s.claim());
  });

  it("deux répartitions concurrentes ne la réservent qu'une fois", async () => {
    const s = await reserved();
    s.world.clock.advance(DISPATCH_LEASE_MS);
    const [a, b] = await Promise.all([s.claim([]), s.claim([])]);
    expect([...a, ...b]).toHaveLength(1);
    expect(s.run().history).toHaveLength(1);
  });
});
