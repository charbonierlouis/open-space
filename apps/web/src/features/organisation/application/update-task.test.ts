import { describe, expect, it } from "vitest";
import { officeFixture, taskFixture } from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { UpdateTask } from "./update-task";

const setup = async (status: "backlog" | "todo" | "review" = "todo") => {
  const world = createOrganisationWorld();
  await world.put({ offices: [officeFixture()], tasks: [taskFixture({ status, agentId: null })] });
  return world;
};

describe("UpdateTask", () => {
  it("modifie titre et description d'une tâche à faire, sans journal", async () => {
    const world = await setup();
    const result = await new UpdateTask(...world.deps).execute("task-1", {
      title: " Neuf ",
      description: "d",
    });
    expect(result).toMatchObject({ ok: true, value: { title: "Neuf", description: "d" } });
    expect(world.uow.snapshot().activity).toEqual([]);
  });

  it("modifie une tâche du backlog", async () => {
    const world = await setup("backlog");
    expect(await new UpdateTask(...world.deps).execute("task-1", { title: "Neuf" })).toMatchObject({
      ok: true,
      value: { title: "Neuf", status: "backlog" },
    });
  });

  it("renvoie not_found, invalid, task_not_editable", async () => {
    const world = await setup();
    const update = new UpdateTask(...world.deps);
    expect(await update.execute("absent", { title: "x" })).toMatchObject({
      error: { code: "not_found" },
    });
    expect(await update.execute("task-1", { title: "" })).toMatchObject({
      error: { code: "invalid", field: "title" },
    });
    const review = await setup("review");
    expect(await new UpdateTask(...review.deps).execute("task-1", { title: "x" })).toMatchObject({
      error: { code: "task_not_editable" },
    });
  });
});
