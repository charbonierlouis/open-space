import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { UpdateAgent } from "./update-agent";

describe("UpdateAgent", () => {
  it("modifie la configuration sans journaliser", async () => {
    const world = createOrganisationWorld();
    await world.put({ offices: [officeFixture()], agents: [agentFixture()] });
    world.clock.advance(10);
    const result = await new UpdateAgent(...world.deps).execute("agent-1", {
      role: "Lead",
      appearance: { color: "#FFFFFF" },
    });
    expect(result).toMatchObject({
      ok: true,
      value: { role: "Lead", appearance: { color: "#ffffff" }, updatedAt: 1010 },
    });
    expect(world.uow.snapshot().activity).toEqual([]);
  });

  it("renvoie not_found ou invalid", async () => {
    const world = createOrganisationWorld();
    await world.put({ offices: [officeFixture()], agents: [agentFixture()] });
    const update = new UpdateAgent(...world.deps);
    expect(await update.execute("absent", { role: "x" })).toMatchObject({
      error: { code: "not_found" },
    });
    expect(await update.execute("agent-1", { name: "" })).toMatchObject({
      error: { code: "invalid", field: "name" },
    });
  });
});
