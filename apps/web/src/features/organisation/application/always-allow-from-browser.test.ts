import { describe, expect, it } from "vitest";
import { FakeOrganisationApi } from "../../../testing/fake-organisation-api";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import { toolPolicyForLevels } from "../domain/tool-policy";
import { AlwaysAllowFromBrowser } from "./always-allow-from-browser";

const setup = () => {
  const api = new FakeOrganisationApi({
    offices: [officeFixture({ id: "a" })],
    agents: [
      agentFixture({ id: "old", officeId: "a" }),
      agentFixture({
        id: "new",
        officeId: "a",
        ...toolPolicyForLevels({ read: "auto", edit: "ask", web: "ask", commands: "ask" }),
      }),
      agentFixture({ id: "ceo", kind: "ceo", officeId: "a" }),
    ],
  });
  return { api, useCase: new AlwaysAllowFromBrowser(api) };
};

describe("AlwaysAllowFromBrowser : « Toujours autoriser » (#207)", () => {
  it("outil de connecteur : le connecteur passe en Automatique, même pour un agent non restreint", async () => {
    const { api, useCase } = setup();
    const result = await useCase.execute("old", "mcp__atlassian__getJiraIssue");
    expect(result).toMatchObject({
      ok: true,
      value: {
        agent: { id: "old", connectorLevels: { atlassian: "auto" } },
        grant: { kind: "connector", connectorId: "atlassian", level: "auto" },
      },
    });
    expect(api.alwaysAllowCalls).toEqual([{ id: "old", tool: "mcp__atlassian__getJiraIssue" }]);
  });

  it("outil de capacité (Bash, Commandes = Demander) : la capacité passe en Automatique", async () => {
    const { useCase } = setup();
    const result = await useCase.execute("new", "Bash");
    expect(result).toMatchObject({
      ok: true,
      value: { grant: { kind: "capability", capability: "commands", level: "auto" } },
    });
  });

  it.each([
    ["ceo", "Bash", "ceo_locked"],
    ["old", "Bash", "agent_not_restricted"],
    ["new", "WebFetch", "invalid"],
    ["ghost", "Bash", "not_found"],
  ])("refus de l'API (%s, %s) rendu avec son code %s", async (id, tool, code) => {
    const { useCase } = setup();
    expect(await useCase.execute(id, tool)).toMatchObject({
      ok: false,
      error: { kind: "rejected", code },
    });
  });

  it("serveur indisponible : « unavailable », rien n'est supposé", async () => {
    const { api, useCase } = setup();
    api.alwaysAllowFailure = { kind: "unavailable" };
    expect(await useCase.execute("new", "Bash")).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
  });
});
