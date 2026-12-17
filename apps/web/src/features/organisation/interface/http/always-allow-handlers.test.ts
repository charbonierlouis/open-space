import { describe, expect, it } from "vitest";
import type { Id } from "@open-space/shared/domain";
import { agentFixture, toolFixture } from "../../../../testing/organisation-fixtures";
import { toolPolicyForLevels } from "../../domain/tool-policy";
import * as handlers from "./handlers";
import { createHttpWorld } from "./testing/http-world";

// `POST /api/agents/:id/permissions/always-allow` : « Toujours autoriser » depuis une demande (#207).

const AGENT_ID = "10000000-0000-4000-8000-000000000097" as Id;
const ASKING = toolPolicyForLevels({ read: "auto", edit: "ask", web: "ask", commands: "ask" });

const post = (agentId: string, body: unknown) =>
  new Request(`http://localhost:3000/api/agents/${agentId}/permissions/always-allow`, {
    method: "POST",
    headers: { host: "localhost:3000", "content-type": "application/json" },
    body: JSON.stringify(body),
  });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = async (response: Response) => (await response.json()) as Record<string, any>;

async function setup(extra: Record<string, unknown> = {}) {
  const world = createHttpWorld();
  world.companyIdOf("user-test");
  await world.uowFor().run(async (tx) => {
    await tx.tools.save(toolFixture({ id: "atlassian" }));
    await tx.agents.save(agentFixture({ id: AGENT_ID, officeId: null, ...ASKING, ...extra }));
  });
  const call = (body: unknown, agentId: string = AGENT_ID) =>
    handlers.alwaysAllowTool(post(agentId, body), world.deps, { agentId });
  return { world, call };
}

describe("POST /api/agents/:agentId/permissions/always-allow", () => {
  it("200 : capacité passée en Automatique, agent et droit rendus", async () => {
    const { call } = await setup();
    const response = await call({ tool: "Bash" });
    expect(response.status).toBe(200);
    const body = await json(response);
    expect(body.grant).toEqual({ kind: "capability", capability: "commands", level: "auto" });
    expect(body.agent.allowedTools).toContain("Bash");
  });

  it("200 : connecteur passé en Automatique", async () => {
    const { call } = await setup();
    const body = await json(await call({ tool: "mcp__atlassian__getJiraIssue" }));
    expect(body.grant).toEqual({ kind: "connector", connectorId: "atlassian", level: "auto" });
    expect(body.agent.connectorLevels).toEqual({ atlassian: "auto" });
  });

  it("400 si la forme est invalide (outil absent, vide, champ en trop)", async () => {
    const { call } = await setup();
    expect((await call({})).status).toBe(400);
    expect((await call({ tool: "" })).status).toBe(400);
    expect((await call({ tool: "Bash", extra: 1 })).status).toBe(400);
  });

  it("422 invalid pour le web ou un outil non rattachable", async () => {
    const { call } = await setup();
    for (const tool of ["WebFetch", "Agent", "mcp__inconnu__x"]) {
      const response = await call({ tool });
      expect(response.status).toBe(422);
      expect((await json(response)).error).toMatchObject({ code: "invalid", field: "tool" });
    }
  });

  it("409 ceo_locked pour le CEO, agent_not_restricted pour une capacité d'un agent non restreint", async () => {
    const ceo = await setup({ kind: "ceo" });
    const locked = await ceo.call({ tool: "Bash" });
    expect(locked.status).toBe(409);
    expect((await json(locked)).error.code).toBe("ceo_locked");
    const legacy = await setup({ requestableTools: undefined });
    const response = await legacy.call({ tool: "Bash" });
    expect(response.status).toBe(409);
    expect((await json(response)).error.code).toBe("agent_not_restricted");
  });

  it("404 pour un agent inconnu", async () => {
    const { call } = await setup();
    expect((await call({ tool: "Bash" }, "10000000-0000-4000-8000-0000000000aa")).status).toBe(404);
  });

  it("200 : skill passée en Automatique (le serveur recalcule la cible)", async () => {
    const { call } = await setup();
    const response = await call({ tool: "Skill", skill: "jira-ticket-analysis" });
    expect(response.status).toBe(200);
    const body = await json(response);
    expect(body.grant).toEqual({ kind: "skill", skill: "jira-ticket-analysis", level: "auto" });
    expect(body.agent.skillLevels).toEqual({ "jira-ticket-analysis": "auto" });
  });

  it("400 : skill trop longue ou non textuelle ; 422 : nom invalide ou skill « Jamais » ; Skill sans nom", async () => {
    const { call } = await setup();
    expect((await call({ tool: "Skill", skill: "a".repeat(300) })).status).toBe(400);
    expect((await call({ tool: "Skill", skill: 3 })).status).toBe(400);
    expect((await call({ tool: "Skill", skill: "../x" })).status).toBe(422);
    expect((await call({ tool: "Skill" })).status).toBe(422);
    const never = await setup({ skillLevels: { deploy: "never" } });
    const response = await never.call({ tool: "Skill", skill: "deploy" });
    expect(response.status).toBe(422);
    expect((await json(response)).error).toMatchObject({ code: "invalid", field: "tool" });
  });

  it("409 ceo_locked pour le CEO", async () => {
    const ceo = await setup({ kind: "ceo" });
    expect((await ceo.call({ tool: "Skill", skill: "deploy" })).status).toBe(409);
  });
});
