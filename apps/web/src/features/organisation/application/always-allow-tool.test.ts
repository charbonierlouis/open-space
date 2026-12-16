import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture, toolFixture } from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { toolPolicyForLevels } from "../domain/tool-policy";
import { AlwaysAllowTool } from "./always-allow-tool";

const asking = toolPolicyForLevels({ read: "auto", edit: "ask", web: "ask", commands: "ask" });

async function setup(agent = agentFixture({ ...asking })) {
  const world = createOrganisationWorld();
  await world.put({
    offices: [officeFixture()],
    agents: [agent],
    tools: [
      toolFixture({ id: "atlassian" }),
      toolFixture({ id: "plug", kind: "plugin", path: "/p" }),
    ],
  });
  return {
    world,
    run: (tool: string) => new AlwaysAllowTool(world.uow, world.clock).execute("agent-1", tool),
  };
}

describe("AlwaysAllowTool", () => {
  it("passe la capacité de l'outil en Automatique, enregistre et rend le droit", async () => {
    const { world, run } = await setup();
    world.clock.advance(10);
    const result = await run("Bash");
    expect(result).toMatchObject({
      ok: true,
      value: { grant: { kind: "capability", capability: "commands", level: "auto" } },
    });
    const stored = world.uow.snapshot().agents[0];
    expect(stored?.allowedTools).toContain("Bash");
    expect(stored?.updatedAt).toBe(1010);
  });

  it("passe un connecteur de l'entreprise en Automatique", async () => {
    const { world, run } = await setup();
    const result = await run("mcp__atlassian__getJiraIssue");
    expect(result).toMatchObject({
      ok: true,
      value: { grant: { kind: "connector", connectorId: "atlassian", level: "auto" } },
    });
    expect(world.uow.snapshot().agents[0]?.connectorLevels).toEqual({ atlassian: "auto" });
  });

  it("not_found pour un agent inconnu", async () => {
    const world = createOrganisationWorld();
    expect(
      await new AlwaysAllowTool(world.uow, world.clock).execute("absent", "Bash"),
    ).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });
  });

  it("refuse un serveur qui n'est pas un connecteur de l'entreprise (inconnu, plugin), sans rien écrire", async () => {
    const { world, run } = await setup();
    const before = world.uow.snapshot().agents[0];
    expect(await run("mcp__fantome__x")).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "tool" },
    });
    expect(await run("mcp__plug__x")).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "tool" },
    });
    expect(world.uow.snapshot().agents[0]).toEqual(before);
  });

  it("refuse le web et le CEO, sans rien écrire", async () => {
    const { world, run } = await setup();
    expect(await run("WebSearch")).toMatchObject({ ok: false, error: { code: "invalid" } });
    const ceo = await setup(agentFixture({ kind: "ceo" }));
    expect(await ceo.run("mcp__atlassian__x")).toMatchObject({
      ok: false,
      error: { code: "ceo_locked" },
    });
    expect(world.uow.snapshot().agents[0]).toEqual(agentFixture({ ...asking }));
  });
});
