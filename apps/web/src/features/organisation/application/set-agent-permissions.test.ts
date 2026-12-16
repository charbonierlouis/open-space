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

describe("SetAgentPermissions : niveaux par connecteur (#207)", () => {
  const seed = (world: ReturnType<typeof createOrganisationWorld>, agent = agentFixture()) =>
    world.put({
      offices: [officeFixture()],
      agents: [agent],
      tools: [toolFixture({ id: "jira" }), toolFixture({ id: "plug", kind: "plugin", path: "/p" })],
    });
  const run = (world: ReturnType<typeof createOrganisationWorld>, ...args: [unknown?, unknown?]) =>
    new SetAgentPermissions(world.uow, world.clock).execute(
      "agent-1",
      args[0] as never,
      args[1] as never,
    );

  it("règle les connecteurs d'un agent NON restreint (sans niveaux de capacité)", async () => {
    const world = createOrganisationWorld();
    await seed(world);
    const result = await run(world, undefined, { jira: "auto" });
    expect(result).toMatchObject({ ok: true, value: { connectorLevels: { jira: "auto" } } });
    expect(world.uow.snapshot().agents[0]?.connectorLevels).toEqual({ jira: "auto" });
  });

  it("règle capacités et connecteurs ensemble, dans une seule écriture", async () => {
    const world = createOrganisationWorld();
    await seed(world, agentFixture({ ...toolPolicyFor(["read"]) }));
    const result = await run(world, levels, { jira: "never" });
    expect(result).toMatchObject({ ok: true, value: { connectorLevels: { jira: "never" } } });
    expect(world.uow.snapshot().agents[0]?.requestableTools).toContain("Edit");
  });

  it("unknown_reference pour un connecteur absent de l'entreprise, sans rien modifier", async () => {
    const world = createOrganisationWorld();
    await seed(world);
    expect(await run(world, undefined, { fantome: "auto" })).toMatchObject({
      ok: false,
      error: { code: "unknown_reference", field: "connectorLevels.fantome" },
    });
    expect(world.uow.snapshot().agents[0]).not.toHaveProperty("connectorLevels");
  });

  it("invalid pour un outil qui n'est pas un connecteur (plugin)", async () => {
    const world = createOrganisationWorld();
    await seed(world);
    expect(await run(world, undefined, { plug: "auto" })).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "connectorLevels.plug" },
    });
  });

  it("refus des capacités : rien n'est écrit, connecteurs compris", async () => {
    const world = createOrganisationWorld();
    await seed(world);
    expect(await run(world, levels, { jira: "auto" })).toMatchObject({
      ok: false,
      error: { code: "agent_not_restricted" },
    });
    expect(world.uow.snapshot().agents[0]).not.toHaveProperty("connectorLevels");
  });

  it("invalid si rien n'est à régler", async () => {
    const world = createOrganisationWorld();
    await seed(world);
    expect(await run(world)).toMatchObject({ ok: false, error: { code: "invalid" } });
  });
});
