import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { toolPolicyForLevels } from "../domain/tool-policy";
import { AlwaysAllowTool } from "./always-allow-tool";

const asking = toolPolicyForLevels({ read: "auto", edit: "ask", web: "ask", commands: "ask" });

async function setup(agent = agentFixture({ ...asking })) {
  const world = createOrganisationWorld();
  await world.put({
    offices: [officeFixture()],
    agents: [agent],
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

  it("connecteur Claude Code : rend le droit pour la tâche, sans écrire la fiche de l'agent (#290)", async () => {
    const { world, run } = await setup();
    const before = world.uow.snapshot().agents[0];
    world.clock.advance(10);
    const result = await run("mcp__atlassian__getJiraIssue");
    expect(result).toMatchObject({
      ok: true,
      value: { grant: { kind: "connector", server: "atlassian", level: "auto" } },
    });
    expect(world.uow.snapshot().agents[0]).toEqual(before);
  });

  it("n'exige aucun outil d'entreprise pour un serveur de Claude Code (claude.ai compris)", async () => {
    const world = createOrganisationWorld();
    await world.put({ offices: [officeFixture()], agents: [agentFixture({ ...asking })] });
    const result = await new AlwaysAllowTool(world.uow, world.clock).execute(
      "agent-1",
      "mcp__claude_ai_Figma__get_design",
    );
    expect(result).toMatchObject({ ok: true, value: { grant: { server: "claude_ai_Figma" } } });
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

  it("refuse un serveur interne d'Open Space, sans rien écrire", async () => {
    const { world, run } = await setup();
    const before = world.uow.snapshot().agents[0];
    expect(await run("mcp__open_space_browser__navigate")).toMatchObject({
      ok: false,
      error: { code: "invalid" },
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
