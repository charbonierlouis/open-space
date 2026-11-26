import { describe, expect, it } from "vitest";
import { FakeOrganisationApi } from "../../../testing/fake-organisation-api";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import { DismissAgentFromBrowser } from "./dismiss-agent-from-browser";

const setup = () => {
  const api = new FakeOrganisationApi({
    offices: [officeFixture({ id: "a" })],
    agents: [agentFixture({ id: "ada", officeId: "a" })],
  });
  return { api, dismiss: new DismissAgentFromBrowser(api) };
};

describe("DismissAgentFromBrowser", () => {
  it("renvoie un agent libre", async () => {
    const { api, dismiss } = setup();
    expect(await dismiss.execute("ada")).toEqual({ ok: true, value: undefined });
    expect(api.dismissed).toEqual(["ada"]);
    expect(api.agents).toEqual([]);
  });

  it("transmet le refus du serveur pour un agent qui a une tâche en cours", async () => {
    const { api, dismiss } = setup();
    api.busyAgentIds.add("ada");
    expect(await dismiss.execute("ada")).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "agent_has_open_tasks" },
    });
    expect(api.agents).toHaveLength(1);
  });

  it("transmet un agent déjà renvoyé (not_found) et l'indisponibilité", async () => {
    const { api, dismiss } = setup();
    expect(await dismiss.execute("zzz")).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "not_found" },
    });
    api.dismissFailure = { kind: "unavailable" };
    expect(await dismiss.execute("ada")).toEqual({ ok: false, error: { kind: "unavailable" } });
  });
});
