import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture, taskFixture } from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { ChangeTaskStatus } from "./change-task-status";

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
});
