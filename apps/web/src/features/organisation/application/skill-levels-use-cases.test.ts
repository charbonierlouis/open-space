import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture, toolFixture } from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { toolPolicyFor } from "../domain/tool-policy";
import { AlwaysAllowTool } from "./always-allow-tool";
import { SetAgentPermissions } from "./set-agent-permissions";

async function world(agent = agentFixture({ ...toolPolicyFor(["read"]) })) {
  const w = createOrganisationWorld();
  await w.put({
    offices: [officeFixture()],
    agents: [agent],
    tools: [toolFixture({ id: "atlassian" })],
  });
  return w;
}

describe("SetAgentPermissions : niveaux par skill (#209)", () => {
  it("enregistre skillLevels seul", async () => {
    const w = await world();
    const result = await new SetAgentPermissions(w.uow, w.clock).execute(
      "agent-1",
      undefined,
      undefined,
      { deploy: "auto" },
    );
    expect(result).toMatchObject({ ok: true, value: { skillLevels: { deploy: "auto" } } });
    expect(w.uow.snapshot().agents[0]?.skillLevels).toEqual({ deploy: "auto" });
  });

  it("enregistre capacités, connecteurs et skills en une écriture ; un refus n'écrit rien", async () => {
    const w = await world();
    const levels = { read: "auto", edit: "ask", web: "never", commands: "auto" };
    const ok = await new SetAgentPermissions(w.uow, w.clock).execute(
      "agent-1",
      levels,
      { atlassian: "auto" },
      { deploy: "never" },
    );
    expect(ok).toMatchObject({
      ok: true,
      value: { connectorLevels: { atlassian: "auto" }, skillLevels: { deploy: "never" } },
    });
    const before = w.uow.snapshot().agents[0];
    const refused = await new SetAgentPermissions(w.uow, w.clock).execute(
      "agent-1",
      levels,
      { atlassian: "ask" },
      { "Mauvais Nom": "auto" },
    );
    expect(refused).toMatchObject({ ok: false, error: { code: "invalid", field: "skillLevels" } });
    expect(w.uow.snapshot().agents[0]).toEqual(before);
  });

  it("un agent non restreint peut régler ses skills ; le CEO est refusé", async () => {
    const legacy = await world(agentFixture());
    expect(
      await new SetAgentPermissions(legacy.uow, legacy.clock).execute(
        "agent-1",
        undefined,
        undefined,
        {
          deploy: "ask",
        },
      ),
    ).toMatchObject({ ok: true });
    const ceo = await world(agentFixture({ kind: "ceo" }));
    expect(
      await new SetAgentPermissions(ceo.uow, ceo.clock).execute("agent-1", undefined, undefined, {
        deploy: "ask",
      }),
    ).toMatchObject({ ok: false, error: { code: "ceo_locked" } });
  });
});

describe("AlwaysAllowTool : skill (#209)", () => {
  it("passe la skill en auto, enregistre et rend le droit", async () => {
    const w = await world();
    const result = await new AlwaysAllowTool(w.uow, w.clock).execute("agent-1", "Skill", "deploy");
    expect(result).toMatchObject({
      ok: true,
      value: { grant: { kind: "skill", skill: "deploy", level: "auto" } },
    });
    expect(w.uow.snapshot().agents[0]?.skillLevels).toEqual({ deploy: "auto" });
  });

  it("refuse une skill « Jamais » ou un nom invalide, sans rien écrire", async () => {
    const w = await world(agentFixture({ skillLevels: { deploy: "never" } }));
    const before = w.uow.snapshot().agents[0];
    const use = new AlwaysAllowTool(w.uow, w.clock);
    expect(await use.execute("agent-1", "Skill", "deploy")).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "tool" },
    });
    expect(await use.execute("agent-1", "Skill", "../x")).toMatchObject({ ok: false });
    expect(await use.execute("agent-1", "Skill")).toMatchObject({ ok: false });
    expect(w.uow.snapshot().agents[0]).toEqual(before);
  });
});
