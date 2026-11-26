import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { GetAgent } from "./get-agent";
import { ListAgents } from "./list-agents";

describe("ListAgents / GetAgent", () => {
  it("filtre par bureau, sans bureau (null) ou liste tout", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture(), officeFixture({ id: "office-2", slot: { x: 1, y: 0 } })],
      agents: [
        agentFixture({ id: "a1" }),
        agentFixture({ id: "a2", officeId: "office-2" }),
        agentFixture({ id: "a3", officeId: null }),
      ],
    });
    const list = new ListAgents(world.uow);
    const ids = async (filter?: { officeId?: string | null }) => {
      const result = await list.execute(filter);
      return result.ok ? result.value.map((a) => a.id) : [];
    };
    expect(await ids()).toEqual(["a1", "a2", "a3"]);
    expect(await ids({ officeId: "office-2" })).toEqual(["a2"]);
    expect(await ids({ officeId: null })).toEqual(["a3"]);
  });

  it("renvoie un agent, ou not_found", async () => {
    const world = createOrganisationWorld();
    await world.put({ offices: [officeFixture()], agents: [agentFixture()] });
    const get = new GetAgent(world.uow);
    expect(await get.execute("agent-1")).toMatchObject({ ok: true, value: { id: "agent-1" } });
    expect(await get.execute("absent")).toMatchObject({ error: { code: "not_found" } });
  });
});
