import { describe, expect, it } from "vitest";
import { FakeOrganisationApi } from "../../../testing/fake-organisation-api";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import { ChangeAgentModelFromBrowser } from "./change-agent-model-from-browser";

const setup = () => {
  const api = new FakeOrganisationApi({
    offices: [officeFixture({ id: "a" })],
    agents: [agentFixture({ id: "1", officeId: "a", model: "" })],
  });
  return { api, useCase: new ChangeAgentModelFromBrowser(api) };
};

describe("ChangeAgentModelFromBrowser (#125)", () => {
  it("renvoie l'agent avec son nouveau modèle (alias stocké)", async () => {
    const { useCase } = setup();
    const result = await useCase.execute("1", "opus");
    expect(result.ok && result.value.model).toBe("opus");
  });

  it("« Par défaut » stocke la chaîne vide", async () => {
    const { api, useCase } = setup();
    await useCase.execute("1", "haiku");
    const result = await useCase.execute("1", "default");
    expect(result.ok && result.value.model).toBe("");
    expect(api.agents[0]?.model).toBe("");
  });

  it("garde le refus de l'API (ceo_locked) avec son message", async () => {
    const { api, useCase } = setup();
    api.reviseFailure = {
      kind: "rejected",
      code: "ceo_locked",
      message: "Le CEO ne se modifie pas.",
    };
    expect(await useCase.execute("1", "opus")).toEqual({
      ok: false,
      error: { kind: "rejected", code: "ceo_locked", message: "Le CEO ne se modifie pas." },
    });
  });

  it("agent inconnu : refus not_found", async () => {
    const { useCase } = setup();
    expect(await useCase.execute("zzz", "opus")).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "not_found" },
    });
  });

  it("panne : indisponible", async () => {
    const { api, useCase } = setup();
    api.reviseFailure = { kind: "unavailable" };
    expect(await useCase.execute("1", "opus")).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
  });
});
