import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture, taskFixture } from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { GetTask } from "./get-task";
import { ListTasks } from "./list-tasks";

describe("ListTasks / GetTask", () => {
  it("filtre par bureau, agent et statut", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture(), officeFixture({ id: "office-2" })],
      agents: [agentFixture()],
      tasks: [
        taskFixture({ id: "t1", status: "todo" }),
        taskFixture({ id: "t2", status: "review" }),
        taskFixture({ id: "t3", officeId: "office-2", agentId: null }),
      ],
    });
    const list = new ListTasks(world.uow);
    const ids = async (filter?: Parameters<ListTasks["execute"]>[0]) => {
      const result = await list.execute(filter);
      return result.ok ? result.value.map((t) => t.id) : [];
    };
    expect(await ids()).toEqual(["t1", "t2", "t3"]);
    expect(await ids({ officeId: "office-2" })).toEqual(["t3"]);
    expect(await ids({ agentId: "agent-1" })).toEqual(["t1", "t2"]);
    expect(await ids({ status: "review" })).toEqual(["t2"]);
  });

  it("renvoie une tâche, ou not_found", async () => {
    const world = createOrganisationWorld();
    await world.put({ offices: [officeFixture()], tasks: [taskFixture({ agentId: null })] });
    const get = new GetTask(world.uow);
    expect(await get.execute("task-1")).toMatchObject({ ok: true, value: { id: "task-1" } });
    expect(await get.execute("absent")).toMatchObject({ error: { code: "not_found" } });
  });
});
