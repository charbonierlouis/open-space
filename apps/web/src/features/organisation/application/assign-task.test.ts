import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture, taskFixture } from "../../../testing/organisation-fixtures";
import { recordLocks } from "../../../testing/lock-recorder";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { AssignTask } from "./assign-task";

const setup = async (taskOverride = {}) => {
  const world = createOrganisationWorld();
  await world.put({
    offices: [officeFixture(), officeFixture({ id: "office-2", slot: { x: 1, y: 0 } })],
    agents: [agentFixture(), agentFixture({ id: "other", officeId: "office-2" })],
    tasks: [taskFixture({ status: "backlog", agentId: null, ...taskOverride })],
  });
  return world;
};

describe("AssignTask", () => {
  it("verrouille le bureau, l'agent puis la tâche (ordre documenté) pour affecter", async () => {
    const world = await setup();
    const locks: string[] = [];
    await new AssignTask(recordLocks(world.uow, locks), world.ids, world.clock).execute(
      "task-1",
      "agent-1",
    );
    expect(locks).toEqual(["office:office-1", "agent:agent-1", "task:task-1"]);
  });

  it("affecte un agent à une tâche du backlog (elle passe à faire) et journalise task.assigned", async () => {
    const world = await setup();
    const result = await new AssignTask(...world.deps).execute("task-1", "agent-1");
    expect(result).toMatchObject({ ok: true, value: { agentId: "agent-1", status: "todo" } });
    expect(world.uow.snapshot().activity).toMatchObject([
      { kind: "task.assigned", taskId: "task-1", agentId: "agent-1" },
    ]);
  });

  it("désaffecte une tâche à faire avec null : retour dans le backlog, task.unassigned (agent d'origine conservé)", async () => {
    const world = await setup({ status: "todo", agentId: "agent-1" });
    const result = await new AssignTask(...world.deps).execute("task-1", null);
    expect(result).toMatchObject({ ok: true, value: { agentId: null, status: "backlog" } });
    expect(world.uow.snapshot().activity).toMatchObject([
      {
        kind: "task.unassigned",
        taskId: "task-1",
        agentId: "agent-1",
        message: expect.stringContaining("backlog"),
      },
    ]);
  });

  it("refuse de retirer l'agent d'une tâche en cours (task_in_progress) sans rien écrire", async () => {
    const world = await setup({ status: "in_progress", agentId: "agent-1" });
    expect(await new AssignTask(...world.deps).execute("task-1", null)).toMatchObject({
      error: { code: "task_in_progress" },
    });
    expect(world.uow.snapshot().tasks[0]).toMatchObject({
      status: "in_progress",
      agentId: "agent-1",
    });
    expect(world.uow.snapshot().activity).toEqual([]);
  });

  it("renvoie not_found, unknown_reference, agent_not_in_office, task_not_editable", async () => {
    const world = await setup();
    const assign = new AssignTask(...world.deps);
    expect(await assign.execute("absent", "agent-1")).toMatchObject({
      error: { code: "not_found" },
    });
    expect(await assign.execute("task-1", "absent")).toMatchObject({
      error: { code: "unknown_reference", field: "agentId" },
    });
    expect(await assign.execute("task-1", "other")).toMatchObject({
      error: { code: "agent_not_in_office" },
    });
    const review = await setup({ status: "review" });
    expect(await new AssignTask(...review.deps).execute("task-1", "agent-1")).toMatchObject({
      error: { code: "task_not_editable" },
    });
    expect(review.uow.snapshot().activity).toEqual([]);
  });

  it("refuse de changer l'agent d'une tâche réservée (task_claimed) ou qui tourne ailleurs", async () => {
    const claimed = await setup({
      status: "todo",
      agentId: "agent-1",
      attempt: { id: "att", claimedAt: 1_000 },
    });
    expect(await new AssignTask(...claimed.deps).execute("task-1", null)).toMatchObject({
      error: { code: "task_claimed" },
    });
    const elsewhere = await setup({
      status: "todo",
      agentId: "agent-1",
      failure: { kind: "running_elsewhere", message: "m", since: 1 },
    });
    expect(await new AssignTask(...elsewhere.deps).execute("task-1", null)).toMatchObject({
      error: { code: "task_in_progress" },
    });
    expect(elsewhere.uow.snapshot().tasks[0]?.agentId).toBe("agent-1");
  });
});
