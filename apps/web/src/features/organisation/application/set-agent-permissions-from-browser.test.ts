import { describe, expect, it } from "vitest";
import { FakeOrganisationApi } from "../../../testing/fake-organisation-api";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import { SetAgentPermissionsFromBrowser } from "./set-agent-permissions-from-browser";

const levels = { read: "auto", edit: "auto", web: "never", commands: "ask" } as const;

const setup = () => {
  const api = new FakeOrganisationApi({
    offices: [officeFixture({ id: "a" })],
    agents: [
      agentFixture({ id: "old", officeId: "a" }),
      agentFixture({ id: "new", officeId: "a", requestableTools: [] }),
    ],
  });
  return { api, useCase: new SetAgentPermissionsFromBrowser(api) };
};

describe("SetAgentPermissionsFromBrowser", () => {
  it("renvoie l'agent avec ses nouveaux droits", async () => {
    const { api, useCase } = setup();
    const result = await useCase.execute("new", levels);
    expect(result.ok && result.value.allowedTools).toContain("Edit");
    expect(api.agents[1]?.requestableTools).toContain("Bash");
  });

  it("garde le refus de l'API (agent non restreint) avec son code", async () => {
    const { useCase } = setup();
    expect(await useCase.execute("old", levels)).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "agent_not_restricted" },
    });
  });

  it("agent inconnu : refus not_found", async () => {
    const { useCase } = setup();
    expect(await useCase.execute("ghost", levels)).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "not_found" },
    });
  });

  it("transmet seulement les capacités et les skills : plus de niveaux de connecteur (#290)", async () => {
    const { api, useCase } = setup();
    await useCase.execute("new", levels, { deploy: "auto" });
    expect(api.permissionCalls.at(-1)).toEqual({
      id: "new",
      levels,
      skillLevels: { deploy: "auto" },
    });
  });
});
