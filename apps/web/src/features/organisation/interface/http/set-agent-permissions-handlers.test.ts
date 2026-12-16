import { describe, expect, it } from "vitest";
import type { Id } from "@open-space/shared/domain";
import { agentFixture } from "../../../../testing/organisation-fixtures";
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
