import { describe, expect, it } from "vitest";
import {
  agentFixture,
  completedFixture,
  failedFixture,
  officeFixture,
  routineFixture,
  startedFixture,
  taskFixture,
  workflowFixture,
  workflowRunFixture,
} from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import type { Task } from "../domain/task";
import { ApplyTaskLifecycleEvent } from "./apply-task-lifecycle-event";
import { ClaimTasksForDispatch } from "./claim-tasks-for-dispatch";

const AGENTS = [1, 2, 3, 4];

/** Quatre agents dans un bureau, une tâche à faire chacun (la 1 est la plus ancienne). */
const setup = async (limit: number | null, tasks: Task[] = AGENTS.map((n) => todo(n))) => {
  const world = createOrganisationWorld();
  if (limit !== null) world.uow.setAgentLimit(limit);
  await world.put({
    offices: [officeFixture({ seats: 6 })],
    agents: AGENTS.map((n) => agentFixture({ id: `agent-${n}`, name: `Agent ${n}` })),
    tasks,
  });
  const claim = async (capacity = 10) => {
    const result = await new ClaimTasksForDispatch(...world.deps).execute(capacity);
    if (!result.ok) throw new Error(result.error.message);
    return result.value;
  };
  return { world, claim, claimedIds: async (n?: number) => (await claim(n)).map((a) => a.taskId) };
};

const todo = (n: number, override: Partial<Task> = {}) =>
  taskFixture({ id: `t${n}`, agentId: `agent-${n}`, createdAt: n, ...override });
const running = (n: number) =>
  todo(n, { status: "in_progress", attempt: { id: `attempt-${n}`, claimedAt: 1 } });

describe("ClaimTasksForDispatch : limite d'agents de l'entreprise (#409)", () => {
  it("limite 2, capacité annoncée 10 : les 2 plus anciennes partent, les autres restent à faire", async () => {
    const { world, claimedIds } = await setup(2);
    expect(await claimedIds(10)).toEqual(["t1", "t2"]);
    const waiting = world.uow.snapshot().tasks.filter((t) => t.attempt === null);
    expect(waiting.map((t) => [t.id, t.status])).toEqual([
      ["t3", "todo"],
      ["t4", "todo"],
    ]);
    // Un second passage n'en ajoute aucune : les réservations comptent.
    expect(await claimedIds(10)).toEqual([]);
  });

  it("sans réglage enregistré, la limite est de 3", async () => {
    const { claimedIds } = await setup(null);
    expect(await claimedIds(10)).toEqual(["t1", "t2", "t3"]);
  });

  it("une capacité annoncée plus basse que la limite reste respectée", async () => {
    const { claimedIds } = await setup(10);
    expect(await claimedIds(1)).toEqual(["t1"]);
  });

  it.each([
    ["se termine", completedFixture],
    ["échoue", failedFixture],
    [
      "est interrompue",
      (taskId: string, agentId: string) =>
        ({ ...failedFixture(taskId, agentId), reason: "interrupted" }) as const,
    ],
  ])("quand une tâche en cours %s, la suivante part au passage suivant", async (_label, end) => {
    const { world, claim, claimedIds } = await setup(1);
    const [first] = await claim();
    const apply = new ApplyTaskLifecycleEvent(...world.deps);
    const attemptId = first!.attemptId;
    const started = { ...startedFixture("t1", "agent-1"), attemptId };
    expect(await apply.execute(started)).toEqual({ ok: true, value: { outcome: "applied" } });
    expect(await claimedIds()).toEqual([]);
    expect(await apply.execute({ ...end("t1", "agent-1"), attemptId })).toEqual({
      ok: true,
      value: { outcome: "applied" },
    });
    expect(await claimedIds()).toEqual(["t2"]);
  });

  it("baisse de 3 à 1 : les 3 tâches en cours continuent, rien ne part tant qu'il en reste une", async () => {
    const { world, claimedIds } = await setup(3, [running(1), running(2), running(3), todo(4)]);
    const before = world.uow.snapshot().tasks;
    world.uow.setAgentLimit(1);
    expect(await claimedIds()).toEqual([]);
    expect(world.uow.snapshot().tasks).toEqual(before);
    await world.put({ tasks: [todo(1, { status: "review" }), todo(2, { status: "review" })] });
    expect(await claimedIds()).toEqual([]);
    await world.put({ tasks: [todo(3, { status: "review" })] });
    expect(await claimedIds()).toEqual(["t4"]);
  });

  it("limite 1 : la tâche d'une routine échue est créée mais attend son tour", async () => {
    const { world, claim } = await setup(1, [running(1)]);
    const dueAt = Date.parse("1970-01-05T07:00:00Z"); // lundi 8 h à Paris
    world.clock.advance(dueAt - world.clock.now());
    await world.put({
      routines: [
        routineFixture({ assignee: { kind: "agent", agentId: "agent-2" }, nextDueAt: dueAt }),
      ],
    });
    expect(await claim()).toEqual([]);
    const created = world.uow.snapshot().tasks.find((t) => t.routine !== null);
    expect(created).toMatchObject({ status: "todo", attempt: null });
    await world.put({ tasks: [todo(1, { status: "review" })] });
    expect((await claim()).map((a) => a.taskId)).toEqual([created!.id]);
  });

  it("limite 1 : l'étape suivante d'un workflow attend son tour", async () => {
    const steps = workflowFixture().steps.map((step) => ({ ...step, agentId: "agent-2" }));
    const { world, claimedIds } = await setup(1, [
      running(1),
      todo(2, { status: "in_progress", attempt: null }),
    ]);
    await world.put({ workflowRuns: [workflowRunFixture({ taskId: "t2", steps })] });
    expect(await claimedIds()).toEqual([]);
    await world.put({ tasks: [todo(1, { status: "review" })] });
    expect(await claimedIds()).toEqual(["t2"]);
  });

  it("un workflow en pause n'occupe pas de place", async () => {
    const { world, claimedIds } = await setup(1, [running(1), todo(2)]);
    await world.put({
      workflowRuns: [
        workflowRunFixture({ taskId: "t1", status: "paused", pauseMessage: "En pause" }),
      ],
    });
    expect(await claimedIds()).toEqual(["t2"]);
  });

  it("la limite est lue après la prise du verrou de répartition", async () => {
    const { world } = await setup(2);
    const log: string[] = [];
    const spied = {
      run: <T>(work: Parameters<typeof world.uow.run<T>>[0]) =>
        world.uow.run((tx) =>
          work({
            ...tx,
            tasks: {
              ...tx.tasks,
              lockDispatch: async () => {
                await tx.tasks.lockDispatch();
                log.push("verrou");
              },
            },
            agentLimit: {
              get: async () => {
                log.push("limite");
                return tx.agentLimit.get();
              },
            },
          }),
        ),
    };
    await new ClaimTasksForDispatch(spied, world.ids, world.clock).execute(10);
    expect(log).toEqual(["verrou", "limite"]);
  });
});
