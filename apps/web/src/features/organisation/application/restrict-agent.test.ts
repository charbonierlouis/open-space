import { toolPolicyFor } from "../domain/tool-policy";
import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { RestrictAgent } from "./restrict-agent";

describe("RestrictAgent", () => {
  it("pose la liste d'outils permis et enregistre l'agent restreint", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture()],
      agents: [agentFixture({ allowedTools: ["Read", "Edit", "Bash"] })],
    });
    world.clock.advance(10);
    const result = await new RestrictAgent(world.uow, world.clock).execute("agent-1", ["read"]);
    expect(result).toMatchObject({
      ok: true,
      value: { requestableTools: [], toolApproval: "auto_read_only", updatedAt: 1010 },
    });
    const stored = world.uow.snapshot().agents.find((agent) => agent.id === "agent-1");
    expect(stored).toMatchObject({
      requestableTools: [],
      allowedTools: toolPolicyFor(["read"]).allowedTools,
      toolApproval: "auto_read_only",
    });
  });

  it("not_found pour un agent inconnu", async () => {
    const world = createOrganisationWorld();
    expect(
      await new RestrictAgent(world.uow, world.clock).execute("absent", ["read"]),
    ).toMatchObject({ ok: false, error: { code: "not_found" } });
  });

  it("refuse un agent déjà restreint, sans le modifier", async () => {
    const world = createOrganisationWorld();
    const restricted = agentFixture({ requestableTools: ["Edit"], allowedTools: ["Read"] });
    await world.put({ offices: [officeFixture()], agents: [restricted] });
    const result = await new RestrictAgent(world.uow, world.clock).execute("agent-1", []);
    expect(result).toMatchObject({ ok: false, error: { code: "agent_already_restricted" } });
    expect(world.uow.snapshot().agents[0]).toEqual(restricted);
  });

  it("une capacité inconnue est refusée (invalid) sans rien écrire", async () => {
    const world = createOrganisationWorld();
    const legacy = agentFixture();
    await world.put({ offices: [officeFixture()], agents: [legacy] });
    const result = await new RestrictAgent(world.uow, world.clock).execute("agent-1", ["nope"]);
    expect(result).toMatchObject({ ok: false, error: { code: "invalid", field: "capabilities" } });
    expect(world.uow.snapshot().agents[0]).toEqual(legacy);
  });
});
