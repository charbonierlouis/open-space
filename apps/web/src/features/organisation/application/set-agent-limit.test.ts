import { describe, expect, it } from "vitest";
import { FakeCompanyApi } from "../../../testing/fake-company-api";
import { SetAgentLimit } from "./set-agent-limit";

describe("SetAgentLimit : agents au travail en même temps (#411)", () => {
  it("enregistre la valeur et rend l'entreprise à jour", async () => {
    const api = new FakeCompanyApi();
    const result = await new SetAgentLimit(api).execute(8);
    expect(api.calls).toEqual(["agentLimit:8"]);
    expect(result.ok && result.value.maxConcurrentAgents).toBe(8);
  });

  it.each([0, 11, 2.5, Number.NaN])("refuse %s sans appeler le serveur", async (value) => {
    const api = new FakeCompanyApi();
    expect(await new SetAgentLimit(api).execute(value)).toMatchObject({
      ok: false,
      error: { kind: "rejected", field: "maxConcurrentAgents" },
    });
    expect(api.calls).toEqual([]);
  });

  it("rend l'échec du serveur tel quel", async () => {
    const api = new FakeCompanyApi();
    api.renameResult = { ok: false, error: { kind: "unavailable" } };
    expect(await new SetAgentLimit(api).execute(4)).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
  });
});
