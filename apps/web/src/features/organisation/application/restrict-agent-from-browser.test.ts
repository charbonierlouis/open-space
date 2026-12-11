import { describe, expect, it } from "vitest";
import { FakeOrganisationApi } from "../../../testing/fake-organisation-api";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import { RestrictAgentFromBrowser } from "./restrict-agent-from-browser";

const setup = () => {
  const api = new FakeOrganisationApi({
    offices: [officeFixture({ id: "a" })],
    agents: [
      agentFixture({ id: "old", officeId: "a" }),
      agentFixture({ id: "new", officeId: "a", requestableTools: [] }),
    ],
  });
  return { api, useCase: new RestrictAgentFromBrowser(api) };
};

describe("RestrictAgentFromBrowser (#185)", () => {
  it("renvoie l'agent restreint aux capacités choisies", async () => {
    const { api, useCase } = setup();
    const result = await useCase.execute("old", ["read", "web"]);
    expect(result.ok && result.value.requestableTools).toContain("WebFetch");
    expect(api.agents[0]?.requestableTools).toBeDefined();
  });

  it("garde le refus de l'API (agent_already_restricted) avec son message", async () => {
    const { useCase } = setup();
    const result = await useCase.execute("new", ["read"]);
    expect(result).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "agent_already_restricted" },
    });
  });

  it("agent inconnu : refus not_found", async () => {
    const { useCase } = setup();
    expect(await useCase.execute("ghost", ["read"])).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "not_found" },
    });
  });
});
