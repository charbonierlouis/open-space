import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture, taskFixture } from "../../../testing/organisation-fixtures";
import { recordLocks } from "../../../testing/lock-recorder";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { ChangeTaskStatus } from "./change-task-status";
import { MoveAgent } from "./move-agent";

const setup = async (status: "todo" | "in_progress" | "review" | "done") => {
  const world = createOrganisationWorld();
  await world.put({
    offices: [officeFixture()],
    agents: [agentFixture()],
    tasks: [taskFixture({ status, result: status === "review" ? "r" : null })],
  });
  return world;
};

describe("ChangeTaskStatus", () => {
  it("rework verrouille le bureau, l'agent puis la tâche (ordre documenté)", async () => {
    const world = await setup("review");
    const locks: string[] = [];
    await new ChangeTaskStatus(recordLocks(world.uow, locks), world.ids, world.clock).execute(
      "task-1",
      "rework",
    );
    expect(locks).toEqual(["office:office-1", "agent:agent-1", "task:task-1"]);
  });

  it.each([
    ["approve", "review", "done", "task.approved"],
    ["rework", "review", "todo", "task.reworked"],
    ["reset", "in_progress", "todo", "task.reset"],
  ] as const)("%s : %s → %s, journalise %s", async (action, from, to, kind) => {
    const world = await setup(from);
    const result = await new ChangeTaskStatus(...world.deps).execute("task-1", action);
    expect(result).toMatchObject({ ok: true, value: { status: to } });
    expect(world.uow.snapshot().activity).toMatchObject([{ kind, taskId: "task-1" }]);
  });

  it("retry : efface le motif d'un échec bloquant et journalise task.retried", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture()],
      agents: [agentFixture()],
      tasks: [taskFixture({ failure: { kind: "lost", message: "perdue" } })],
    });
    const result = await new ChangeTaskStatus(...world.deps).execute("task-1", "retry");
    expect(result).toMatchObject({ ok: true, value: { status: "todo", failure: null } });
    expect(world.uow.snapshot().activity).toMatchObject([
      { kind: "task.retried", taskId: "task-1" },
    ]);
  });

  it("retry refuse une tâche sans motif bloquant (invalid_transition)", async () => {
    const world = await setup("todo");
    expect(await new ChangeTaskStatus(...world.deps).execute("task-1", "retry")).toMatchObject({
      error: { code: "invalid_transition" },
    });
  });

  it("refuse hors de la ligne de la machine à états (invalid_transition) sans journal", async () => {
    const world = await setup("todo");
    expect(await new ChangeTaskStatus(...world.deps).execute("task-1", "approve")).toMatchObject({
      error: { code: "invalid_transition" },
    });
    expect(world.uow.snapshot().activity).toEqual([]);
  });

  it("renvoie not_found pour une tâche inconnue", async () => {
    const world = await setup("review");
    expect(await new ChangeTaskStatus(...world.deps).execute("absent", "approve")).toMatchObject({
      error: { code: "not_found" },
    });
  });

  describe("agent déplacé pendant la relecture", () => {
    const setupMoved = async () => {
      const world = createOrganisationWorld();
      await world.put({
        offices: [officeFixture(), officeFixture({ id: "office-2", slot: { x: 1, y: 0 } })],
        agents: [agentFixture()],
        tasks: [taskFixture({ status: "review", result: "r" })],
      });
      const moved = await new MoveAgent(...world.deps).execute("agent-1", "office-2");
      expect(moved).toMatchObject({ ok: true, value: { officeId: "office-2" } });
      return world;
    };

    it("rework désaffecte la tâche : elle ne reste pas à un agent d'un autre bureau", async () => {
      const world = await setupMoved();
      const result = await new ChangeTaskStatus(...world.deps).execute("task-1", "rework");
      expect(result).toMatchObject({
        ok: true,
        value: { status: "todo", agentId: null, officeId: "office-1" },
      });
      expect(world.uow.snapshot().activity.at(-1)).toMatchObject({
        kind: "task.reworked",
        taskId: "task-1",
        agentId: "agent-1",
        message: expect.stringContaining("désaffectée"),
      });
    });

    it("rework garde l'agent quand il est resté dans le bureau", async () => {
      const world = await setup("review");
      const result = await new ChangeTaskStatus(...world.deps).execute("task-1", "rework");
      expect(result).toMatchObject({ ok: true, value: { status: "todo", agentId: "agent-1" } });
      expect(world.uow.snapshot().activity.at(-1)?.message).not.toContain("désaffectée");
    });

    it("rework concurrent d'un déplacement : la tâche n'est jamais affectée hors bureau", async () => {
      const world = createOrganisationWorld();
      await world.put({
        offices: [officeFixture(), officeFixture({ id: "office-2", slot: { x: 1, y: 0 } })],
        agents: [agentFixture()],
        tasks: [taskFixture({ status: "review", result: "r" })],
      });
      await Promise.all([
        new MoveAgent(...world.deps).execute("agent-1", "office-2"),
        new ChangeTaskStatus(...world.deps).execute("task-1", "rework"),
      ]);
      const { agents, tasks } = world.uow.snapshot();
      const task = tasks[0];
      const agent = agents[0];
      // Soit le déplacement a été refusé (tâche déjà à faire), soit la tâche a été désaffectée.
      if (task?.agentId !== null) expect(agent?.officeId).toBe(task?.officeId);
    });
  });
});
