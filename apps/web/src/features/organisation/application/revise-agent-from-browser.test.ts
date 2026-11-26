import { describe, expect, it } from "vitest";
import { FakeOrganisationApi } from "../../../testing/fake-organisation-api";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import { ReviseAgentFromBrowser } from "./revise-agent-from-browser";

const studio = officeFixture({ id: "a", name: "Studio" });
const data = officeFixture({ id: "b", name: "Data", slot: { x: 1, y: 0 } });
const ada = agentFixture({ id: "ada", name: "Ada", officeId: "a" });
const setup = () => {
  const api = new FakeOrganisationApi({ offices: [studio, data], agents: [ada] });
  return { api, revise: new ReviseAgentFromBrowser(api) };
};

describe("ReviseAgentFromBrowser", () => {
  it("envoie en un seul appel la configuration normalisée et le bureau cible", async () => {
    const { api, revise } = setup();
    const result = await revise.execute("ada", {
      changes: { name: "  Rose ", appearance: { color: "#3B82F6" } },
      officeId: "b",
    });
    expect(api.revised).toEqual([
      {
        id: "ada",
        revision: { changes: { name: "Rose", appearance: { color: "#3b82f6" } }, officeId: "b" },
      },
    ]);
    expect(result).toMatchObject({
      ok: true,
      value: { name: "Rose", officeId: "b", appearance: { color: "#3b82f6" } },
    });
  });

  it("n'envoie pas de bureau quand l'agent ne bouge pas", async () => {
    const { api, revise } = setup();
    await revise.execute("ada", { changes: { role: "Cheffe" } });
    expect(api.revised[0]?.revision).toEqual({ changes: { role: "Cheffe" } });
  });

  it("accepte un simple déplacement", async () => {
    const { api, revise } = setup();
    const result = await revise.execute("ada", { changes: {}, officeId: "b" });
    expect(result).toMatchObject({ ok: true, value: { officeId: "b" } });
    expect(api.revised).toHaveLength(1);
  });

  it("refuse une saisie invalide sans appeler l'API, champ par champ", async () => {
    const { api, revise } = setup();
    const result = await revise.execute("ada", { changes: { name: " ", role: " " } });
    expect(api.revised).toEqual([]);
    if (result.ok || result.error.kind !== "invalid") throw new Error("invalid attendu");
    expect(Object.keys(result.error.errors).sort()).toEqual(["name", "role"]);
  });

  it("refuse une demande vide sans appeler l'API", async () => {
    const { api, revise } = setup();
    const result = await revise.execute("ada", { changes: {} });
    expect(api.revised).toEqual([]);
    expect(result).toEqual({
      ok: false,
      error: { kind: "invalid", errors: { changes: "Aucune modification à enregistrer." } },
    });
  });

  it("transmet un refus de l'API (code, message, champ)", async () => {
    const { api, revise } = setup();
    api.busyAgentIds.add("ada");
    const result = await revise.execute("ada", { changes: {}, officeId: "b" });
    expect(result).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "agent_has_open_tasks" },
    });
    const missing = await revise.execute("zzz", { changes: { name: "X" } });
    expect(missing).toMatchObject({ ok: false, error: { kind: "rejected", code: "not_found" } });
  });

  it("transmet l'indisponibilité", async () => {
    const { api, revise } = setup();
    api.reviseFailure = { kind: "unavailable" };
    expect(await revise.execute("ada", { changes: { name: "X" } })).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
  });
});
