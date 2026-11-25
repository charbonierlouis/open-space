import { describe, expect, it } from "vitest";
import { FakeOrganisationApi } from "../../../testing/fake-organisation-api";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import { LoadOrganisation } from "./load-organisation";

describe("LoadOrganisation", () => {
  it("charge les bureaux et range les agents par bureau", async () => {
    const api = new FakeOrganisationApi({
      offices: [officeFixture({ id: "a" }), officeFixture({ id: "b" })],
      agents: [
        agentFixture({ id: "1", officeId: "a" }),
        agentFixture({ id: "2", officeId: "b" }),
        agentFixture({ id: "3", officeId: null }),
      ],
    });
    const result = await new LoadOrganisation(api).execute();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.offices.map((office) => office.id)).toEqual(["a", "b"]);
    expect(result.value.agentsByOffice["a"]?.map((agent) => agent.id)).toEqual(["1"]);
    expect(result.value.agentsByOffice["b"]?.map((agent) => agent.id)).toEqual(["2"]);
  });

  it("réussit sans bureau", async () => {
    const result = await new LoadOrganisation(new FakeOrganisationApi()).execute();
    expect(result).toEqual({ ok: true, value: { offices: [], agentsByOffice: {} } });
  });

  it("signale « indisponible » si l'API l'est", async () => {
    const api = new FakeOrganisationApi({ offices: [officeFixture()] });
    api.readFailure = { kind: "unavailable" };
    expect(await new LoadOrganisation(api).execute()).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
  });
});
