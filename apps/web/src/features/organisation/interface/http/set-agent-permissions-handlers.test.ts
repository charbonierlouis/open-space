import { describe, expect, it } from "vitest";
import type { Id } from "@open-space/shared/domain";
import { agentFixture, toolFixture } from "../../../../testing/organisation-fixtures";
import { toolPolicyFor } from "../../domain/tool-policy";
import * as handlers from "./handlers";
import { createHttpWorld } from "./testing/http-world";

// `PUT /api/agents/:id/permissions` : droits d'un agent restreint, par capacité.

const AGENT_ID = "10000000-0000-4000-8000-000000000098" as Id;
const LEVELS = { read: "auto", edit: "ask", web: "never", commands: "auto" };

const put = (agentId: string, body: unknown) =>
  new Request(`http://localhost:3000/api/agents/${agentId}/permissions`, {
    method: "PUT",
    headers: { host: "localhost:3000", "content-type": "application/json" },
    body: JSON.stringify(body),
  });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = async (response: Response) => (await response.json()) as Record<string, any>;

async function setup(extra: Record<string, unknown> = {}) {
  const world = createHttpWorld();
  world.companyIdOf("user-test");
  await world
    .uowFor()
    .run((tx) =>
      tx.agents.save(
        agentFixture({ id: AGENT_ID, officeId: null, ...toolPolicyFor(["read"]), ...extra }),
      ),
    );
  const call = (body: unknown, agentId: string = AGENT_ID) =>
    handlers.setAgentPermissions(put(agentId, body), world.deps, { agentId });
  return { world, call };
}

describe("PUT /api/agents/:agentId/permissions", () => {
  it("200 et l'agent avec les outils dérivés des niveaux", async () => {
    const { call } = await setup();
    const response = await call({ levels: LEVELS });
    expect(response.status).toBe(200);
    const { agent } = await json(response);
    expect(agent.allowedTools).toContain("Bash");
    expect(agent.requestableTools).toContain("Edit");
    expect(agent.toolApproval).toBe("ask_always");
  });

  it("400 si la forme est invalide (champ en trop, niveau manquant)", async () => {
    const { call } = await setup();
    expect((await call({ levels: LEVELS, extra: 1 })).status).toBe(400);
    expect((await call({ levels: { read: "auto" } })).status).toBe(400);
    expect((await call({})).status).toBe(400);
  });

  it("422 invalid pour web automatique", async () => {
    const { call } = await setup();
    const response = await call({ levels: { ...LEVELS, web: "auto" } });
    expect(response.status).toBe(422);
    expect((await json(response)).error).toMatchObject({ code: "invalid", field: "levels.web" });
  });

  it("404 pour un agent inconnu", async () => {
    const { call } = await setup();
    const response = await call({ levels: LEVELS }, "10000000-0000-4000-8000-0000000000aa");
    expect(response.status).toBe(404);
  });

  it("409 agent_not_restricted pour un agent non restreint", async () => {
    const { call } = await setup({ requestableTools: undefined });
    const response = await call({ levels: LEVELS });
    expect(response.status).toBe(409);
    expect((await json(response)).error.code).toBe("agent_not_restricted");
  });
});

describe("PUT /api/agents/:agentId/permissions : connecteurs (#207)", () => {
  const withTools = async (extra: Record<string, unknown> = {}) => {
    const setupped = await setup(extra);
    await setupped.world
      .uowFor()
      .run((tx) => tx.tools.save(toolFixture({ id: "jira", name: "Jira" })));
    return setupped;
  };

  it("200 : règle un connecteur seul et renvoie connectorLevels dans l'agent", async () => {
    const { call } = await withTools();
    const response = await call({ connectorLevels: { jira: "auto" } });
    expect(response.status).toBe(200);
    expect((await json(response)).agent.connectorLevels).toEqual({ jira: "auto" });
  });

  it("200 : règle un agent non restreint (connecteurs seuls)", async () => {
    const { call } = await withTools({ requestableTools: undefined });
    expect((await call({ connectorLevels: { jira: "never" } })).status).toBe(200);
  });

  it("200 : capacités et connecteurs ensemble", async () => {
    const { call } = await withTools();
    const { agent } = await json(await call({ levels: LEVELS, connectorLevels: { jira: "ask" } }));
    expect(agent.connectorLevels).toEqual({ jira: "ask" });
    expect(agent.requestableTools).toContain("Edit");
  });

  it("400 : corps vide, niveau de connecteur non textuel", async () => {
    const { call } = await withTools();
    expect((await call({})).status).toBe(400);
    expect((await call({ connectorLevels: { jira: 3 } })).status).toBe(400);
  });

  it("422 : niveau inconnu (invalid) ou connecteur inconnu (unknown_reference)", async () => {
    const { call } = await withTools();
    const level = await call({ connectorLevels: { jira: "toujours" } });
    expect(level.status).toBe(422);
    expect((await json(level)).error).toMatchObject({ code: "invalid" });
    const unknown = await call({ connectorLevels: { absent: "auto" } });
    expect(unknown.status).toBe(422);
    expect((await json(unknown)).error.code).toBe("unknown_reference");
  });

  it("409 ceo_locked pour le CEO", async () => {
    const { call } = await withTools({ kind: "ceo" });
    const response = await call({ connectorLevels: { jira: "auto" } });
    expect(response.status).toBe(409);
    expect((await json(response)).error.code).toBe("ceo_locked");
  });

  it("404 pour un agent inconnu", async () => {
    const { call } = await withTools();
    const response = await call(
      { connectorLevels: { jira: "auto" } },
      "10000000-0000-4000-8000-0000000000aa",
    );
    expect(response.status).toBe(404);
  });

  it("200 : règle les skills seules et renvoie skillLevels dans l'agent (#209)", async () => {
    const { call } = await setup();
    const response = await call({ skillLevels: { deploy: "auto" } });
    expect(response.status).toBe(200);
    expect((await json(response)).agent.skillLevels).toEqual({ deploy: "auto" });
  });

  it("200 : `{}` efface les niveaux de skills", async () => {
    const { call } = await setup({ skillLevels: { deploy: "auto" } });
    const { agent } = await json(await call({ skillLevels: {} }));
    expect(agent).not.toHaveProperty("skillLevels");
  });

  it("200 : capacités, connecteurs et skills ensemble", async () => {
    const { call } = await withTools();
    const { agent } = await json(
      await call({
        levels: LEVELS,
        connectorLevels: { jira: "ask" },
        skillLevels: { lint: "never" },
      }),
    );
    expect(agent.skillLevels).toEqual({ lint: "never" });
    expect(agent.connectorLevels).toEqual({ jira: "ask" });
  });

  it("400 sur un niveau non textuel ; 422 sur un niveau ou un nom invalide (#209)", async () => {
    const { call } = await setup();
    expect((await call({ skillLevels: { deploy: 3 } })).status).toBe(400);
    const level = await call({ skillLevels: { deploy: "toujours" } });
    expect(level.status).toBe(422);
    expect((await json(level)).error).toMatchObject({ field: "skillLevels.deploy" });
    expect((await call({ skillLevels: { "Mauvais Nom": "auto" } })).status).toBe(422);
  });

  it("409 ceo_locked pour le CEO (skills)", async () => {
    const { call } = await setup({ kind: "ceo" });
    const response = await call({ skillLevels: { deploy: "auto" } });
    expect(response.status).toBe(409);
    expect((await json(response)).error.code).toBe("ceo_locked");
  });
});
