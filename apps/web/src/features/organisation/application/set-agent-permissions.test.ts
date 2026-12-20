import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture, toolFixture } from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { toolPolicyFor } from "../domain/tool-policy";
import { SetAgentPermissions } from "./set-agent-permissions";

const levels = { read: "auto", edit: "ask", web: "never", commands: "auto" } as const;

describe("SetAgentPermissions", () => {
  it("enregistre la politique dérivée des niveaux d'un agent restreint", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture()],
      agents: [agentFixture({ ...toolPolicyFor(["read"]) })],
    });
    world.clock.advance(10);
    const result = await new SetAgentPermissions(world.uow, world.clock).execute("agent-1", levels);
    expect(result).toMatchObject({
      ok: true,
      value: { toolApproval: "ask_always", updatedAt: 1010 },
    });
    const stored = world.uow.snapshot().agents[0];
    expect(stored?.allowedTools).toContain("Bash");
    expect(stored?.requestableTools).toContain("Edit");
  });

  it("not_found pour un agent inconnu", async () => {
    const world = createOrganisationWorld();
    expect(
      await new SetAgentPermissions(world.uow, world.clock).execute("absent", levels),
    ).toMatchObject({ ok: false, error: { code: "not_found" } });
  });

  it("refuse un agent non restreint, sans le modifier", async () => {
    const world = createOrganisationWorld();
    const legacy = agentFixture();
    await world.put({ offices: [officeFixture()], agents: [legacy] });
    const result = await new SetAgentPermissions(world.uow, world.clock).execute("agent-1", levels);
    expect(result).toMatchObject({ ok: false, error: { code: "agent_not_restricted" } });
    expect(world.uow.snapshot().agents[0]).toEqual(legacy);
  });
});

describe("SetAgentPermissions : plus de niveaux par connecteur (#290)", () => {
  it("invalid si rien n'est à régler (ni capacités, ni skills)", async () => {
    const world = createOrganisationWorld();
    await world.put({ offices: [officeFixture()], agents: [agentFixture()] });
    const result = await new SetAgentPermissions(world.uow, world.clock).execute(
      "agent-1",
      undefined,
    );
    expect(result).toMatchObject({ ok: false, error: { code: "invalid" } });
  });

  it("l'agent n'a jamais de connectorLevels après un réglage de capacités", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture()],
      agents: [agentFixture({ ...toolPolicyFor(["read"]) })],
    });
    await new SetAgentPermissions(world.uow, world.clock).execute("agent-1", levels);
    expect(world.uow.snapshot().agents[0]).not.toHaveProperty("connectorLevels");
  });
});
