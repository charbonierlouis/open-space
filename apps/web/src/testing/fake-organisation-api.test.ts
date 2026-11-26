import { describe, expect, it } from "vitest";
import { FakeOrganisationApi } from "./fake-organisation-api";
import { agentFixture, officeFixture } from "./organisation-fixtures";

describe("FakeOrganisationApi.createOffice (fidèle à l'API)", () => {
  it("refuse une ambiance inconnue (rejected, champ ambiance)", async () => {
    const api = new FakeOrganisationApi();
    const result = await api.createOffice({
      name: "Studio",
      workingDirectory: "apps/web",
      seats: 4,
      ambiance: "marbre",
    });
    expect(result).toMatchObject({
      ok: false,
      error: { kind: "rejected", field: "ambiance" },
    });
    expect(api.offices).toEqual([]);
  });
});

describe("FakeOrganisationApi.createOffice : champ des refus", () => {
  const draft = { name: "Studio", workingDirectory: "apps/web", seats: 4 };

  it("ne renseigne `field` que pour les erreurs invalid", async () => {
    const api = new FakeOrganisationApi({ offices: [officeFixture()] });
    const taken = await api.createOffice({ ...draft, slot: { x: 0, y: 0 } });
    expect(taken).toMatchObject({ ok: false, error: { code: "slot_taken" } });
    expect(!taken.ok && "field" in taken.error).toBe(false);
    const far = await api.createOffice({ ...draft, slot: { x: 5, y: 0 } });
    expect(far).toMatchObject({ ok: false, error: { code: "slot_not_adjacent" } });
    expect(!far.ok && "field" in far.error).toBe(false);
  });
});

describe("FakeOrganisationApi.reviseAgent / dismissAgent (fidèles à l'API, #52)", () => {
  const a = officeFixture({ id: "a", name: "A", seats: 3 });
  const b = officeFixture({ id: "b", name: "B", seats: 3, slot: { x: 1, y: 0 } });
  const ada = agentFixture({ id: "ada", officeId: "a" });

  it("modifie la configuration et déplace l'agent en une fois", async () => {
    const api = new FakeOrganisationApi({ offices: [a, b], agents: [ada] });
    const result = await api.reviseAgent("ada", { changes: { name: "Rose" }, officeId: "b" });
    expect(result).toMatchObject({ ok: true, value: { name: "Rose", officeId: "b" } });
    expect(api.agents[0]).toMatchObject({ name: "Rose", officeId: "b" });
  });

  it("refuse un agent inconnu (not_found), un bureau inconnu, un bureau plein, un agent occupé", async () => {
    const full = [1, 2, 3].map((n) => agentFixture({ id: `f${n}`, officeId: "b" }));
    const api = new FakeOrganisationApi({ offices: [a, b], agents: [ada, ...full] });
    expect(await api.reviseAgent("x", { changes: { name: "Z" } })).toMatchObject({
      error: { code: "not_found" },
    });
    expect(await api.reviseAgent("ada", { changes: {}, officeId: "zzz" })).toMatchObject({
      error: { code: "unknown_reference" },
    });
    expect(await api.reviseAgent("ada", { changes: {}, officeId: "b" })).toMatchObject({
      error: { code: "office_full" },
    });
    api.busyAgentIds.add("ada");
    expect(await api.reviseAgent("ada", { changes: {}, officeId: "b" })).toMatchObject({
      error: { code: "agent_has_open_tasks" },
    });
    expect(api.agents[0]).toMatchObject({ officeId: "a" });
  });

  it("un agent occupé garde sa configuration modifiable sans déplacement", async () => {
    const api = new FakeOrganisationApi({ offices: [a], agents: [ada] });
    api.busyAgentIds.add("ada");
    expect(await api.reviseAgent("ada", { changes: { name: "Rose" } })).toMatchObject({
      ok: true,
      value: { name: "Rose" },
    });
  });

  it("renvoie un agent libre, refuse un agent occupé ou inconnu", async () => {
    const api = new FakeOrganisationApi({ offices: [a], agents: [ada] });
    api.busyAgentIds.add("ada");
    expect(await api.dismissAgent("ada")).toMatchObject({
      error: { code: "agent_has_open_tasks" },
    });
    api.busyAgentIds.clear();
    expect(await api.dismissAgent("ada")).toEqual({ ok: true, value: undefined });
    expect(api.agents).toEqual([]);
    expect(await api.dismissAgent("ada")).toMatchObject({ error: { code: "not_found" } });
  });
});
