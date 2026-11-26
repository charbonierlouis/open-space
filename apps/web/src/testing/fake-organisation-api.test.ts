import { describe, expect, it } from "vitest";
import { FakeOrganisationApi } from "./fake-organisation-api";
import { officeFixture } from "./organisation-fixtures";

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
