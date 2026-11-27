import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture, taskFixture } from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { DeleteTask } from "./delete-task";

describe("DeleteTask", () => {
  it.each(["backlog", "todo", "review", "done"] as const)(
    "supprime une tâche en %s et journalise",
    async (status) => {
      const world = createOrganisationWorld();
      await world.put({
        offices: [officeFixture()],
        tasks: [taskFixture({ status, agentId: null })],
      });
      expect(await new DeleteTask(...world.deps).execute("task-1")).toEqual({
        ok: true,
        value: undefined,
      });
      const snapshot = world.uow.snapshot();
      expect(snapshot.tasks).toEqual([]);
      expect(snapshot.activity).toMatchObject([{ kind: "task.deleted", taskId: "task-1" }]);
    },
  );

  it("refuse une tâche en cours", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture()],
      tasks: [taskFixture({ status: "in_progress", agentId: null })],
    });
    expect(await new DeleteTask(...world.deps).execute("task-1")).toMatchObject({
      error: { code: "task_in_progress" },
    });
    expect(world.uow.snapshot().tasks).toHaveLength(1);
  });

  it("renvoie not_found pour une tâche inconnue", async () => {
    const world = createOrganisationWorld();
    expect(await new DeleteTask(...world.deps).execute("absent")).toMatchObject({
      error: { code: "not_found" },
    });
  });

  it("refuse une tâche dont la réservation est active (task_claimed), l'accepte une fois expirée", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture()],
      agents: [agentFixture()],
      tasks: [taskFixture({ attempt: { id: "att", claimedAt: 1_000 } })],
    });
    expect(await new DeleteTask(...world.deps).execute("task-1")).toMatchObject({
      error: { code: "task_claimed" },
    });
    world.clock.advance(30_000);
    expect((await new DeleteTask(...world.deps).execute("task-1")).ok).toBe(true);
  });

  it("refuse une tâche qui tourne déjà ailleurs", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture()],
      agents: [agentFixture()],
      tasks: [taskFixture({ failure: { kind: "running_elsewhere", message: "m", since: 1 } })],
    });
    expect(await new DeleteTask(...world.deps).execute("task-1")).toMatchObject({
      error: { code: "task_in_progress" },
    });
    expect(world.uow.snapshot().tasks).toHaveLength(1);
  });
});
