import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture, taskFixture } from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { LOST_SESSION_MESSAGE, RECONCILE_GRACE_MS } from "../domain/task";
import { ReconcileRunningTasks } from "./reconcile-running-tasks";

// Horloge du monde de test : 1 000. Réservation à 1 000 − 20 000 : plus ancienne que le délai de grâce.
const OLD = { id: "att-old", claimedAt: 1_000 - 2 * RECONCILE_GRACE_MS };
const FRESH = { id: "att-new", claimedAt: 1_000 - 1 };

const setup = async (tasks: ReturnType<typeof taskFixture>[]) => {
  const world = createOrganisationWorld();
  await world.put({ offices: [officeFixture()], agents: [agentFixture()], tasks });
  return world;
};

const reconcile = async (
  world: Awaited<ReturnType<typeof setup>>,
  alive: { taskId: string; attemptId: string }[],
) => {
  const result = await new ReconcileRunningTasks(...world.deps).execute({
    alive,
  });
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

describe("ReconcileRunningTasks", () => {
  it("déclare perdue une tâche en cours absente du bridge au-delà du délai de grâce", async () => {
    const world = await setup([taskFixture({ status: "in_progress", attempt: OLD })]);
    expect(await reconcile(world, [])).toEqual({ lost: ["task-1"] });
    const snapshot = world.uow.snapshot();
    expect(snapshot.tasks[0]).toMatchObject({
      status: "todo",
      attempt: null,
      failure: { kind: "lost", message: LOST_SESSION_MESSAGE },
    });
    expect(snapshot.activity).toMatchObject([
      { kind: "task.lost", taskId: "task-1", agentId: "agent-1", officeId: "office-1" },
    ]);
  });

  it("laisse une tâche vivante côté bridge (même taskId et même tentative)", async () => {
    const world = await setup([taskFixture({ status: "in_progress", attempt: OLD })]);
    expect(await reconcile(world, [{ taskId: "task-1", attemptId: "att-old" }])).toEqual({
      lost: [],
    });
    expect(world.uow.snapshot().tasks[0]).toMatchObject({ status: "in_progress" });
    expect(world.uow.snapshot().activity).toEqual([]);
  });

  it("laisse une tâche réservée depuis moins du délai de grâce (horloge du serveur)", async () => {
    const world = await setup([taskFixture({ status: "in_progress", attempt: FRESH })]);
    expect(await reconcile(world, [])).toEqual({ lost: [] });
    world.clock.advance(RECONCILE_GRACE_MS + 1);
    expect(await reconcile(world, [])).toEqual({ lost: ["task-1"] });
  });

  it("ne touche ni les tâches à faire, ni celles en relecture", async () => {
    const world = await setup([
      taskFixture({ id: "t1", attempt: OLD }),
      taskFixture({ id: "t2", status: "review", attempt: null }),
    ]);
    expect(await reconcile(world, [])).toEqual({ lost: [] });
  });

  it("traite plusieurs tâches et renvoie leurs identifiants", async () => {
    const world = await setup([
      taskFixture({ id: "t1", status: "in_progress", attempt: OLD }),
      taskFixture({ id: "t2", status: "in_progress", attempt: OLD, agentId: null }),
      taskFixture({ id: "t3", status: "in_progress", attempt: OLD }),
    ]);
    const { lost } = await reconcile(world, [{ taskId: "t3", attemptId: "att-old" }]);
    expect([...lost].sort()).toEqual(["t1", "t2"]);
    expect(world.uow.snapshot().activity.map((e) => e.kind)).toEqual(["task.lost", "task.lost"]);
  });

  it("saute une tâche qui a changé d'état entre la lecture et le verrou", async () => {
    const world = await setup([taskFixture({ status: "in_progress", attempt: OLD })]);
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
    const result = await new ReconcileRunningTasks(racing, world.ids, world.clock).execute({
      alive: [],
    });
    expect(result).toEqual({ ok: true, value: { lost: [] } });
    expect(world.uow.snapshot().activity).toEqual([]);
  });

  it("deux réconciliations concurrentes : une seule déclare la perte (un seul journal)", async () => {
    const world = await setup([taskFixture({ status: "in_progress", attempt: OLD })]);
    const run = new ReconcileRunningTasks(...world.deps);
    const [a, b] = await Promise.all([run.execute({ alive: [] }), run.execute({ alive: [] })]);
    const lost = [a, b].map((r) => (r.ok ? r.value.lost.length : -1)).sort();
    expect(lost).toEqual([0, 1]);
    expect(world.uow.snapshot().activity).toHaveLength(1);
  });

  describe("tâche qui tourne déjà ailleurs (refus task_already_running)", () => {
    const elsewhere = {
      kind: "running_elsewhere",
      message: "m",
      since: 1_000 - 2 * RECONCILE_GRACE_MS,
    } as const;
    const stale = { updatedAt: 1_000 };

    it("est déclarée perdue quand aucune de ses sessions n'est vivante au-delà du délai de grâce", async () => {
      const world = await setup([taskFixture({ failure: elsewhere, ...stale })]);
      expect(await reconcile(world, [])).toEqual({ lost: ["task-1"] });
      expect(world.uow.snapshot().tasks[0]).toMatchObject({
        status: "todo",
        failure: { kind: "lost", message: LOST_SESSION_MESSAGE },
      });
      expect(world.uow.snapshot().activity).toMatchObject([{ kind: "task.lost" }]);
    });

    it("reste en l'état quand une session de la tâche est vivante (n'importe quelle tentative)", async () => {
      const world = await setup([taskFixture({ failure: elsewhere, ...stale })]);
      expect(await reconcile(world, [{ taskId: "task-1", attemptId: "autre" }])).toEqual({
        lost: [],
      });
      expect(world.uow.snapshot().tasks[0]?.failure).toEqual(elsewhere);
    });
  });
});
