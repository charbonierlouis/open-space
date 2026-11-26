import { describe, expect, it } from "vitest";
import { FakeOrganisationApi } from "../../../testing/fake-organisation-api";
import { officeFixture } from "../../../testing/organisation-fixtures";
import { ChangeOfficeFromBrowser } from "./change-office-from-browser";

const studio = officeFixture({ id: "a", name: "Studio" });

describe("ChangeOfficeFromBrowser", () => {
  it("renomme le bureau avec le nom normalisé", async () => {
    const api = new FakeOrganisationApi({ offices: [studio] });
    const result = await new ChangeOfficeFromBrowser(api).execute("a", { name: "  Data " });
    expect(api.updated).toEqual([{ id: "a", changes: { name: "Data" } }]);
    expect(result).toMatchObject({ ok: true, value: { id: "a", name: "Data" } });
  });

  it("change l'ambiance", async () => {
    const api = new FakeOrganisationApi({ offices: [studio] });
    const result = await new ChangeOfficeFromBrowser(api).execute("a", { ambiance: "gaming" });
    expect(result).toMatchObject({ ok: true, value: { ambiance: "gaming" } });
  });

  it("refuse un nom vide ou une ambiance inconnue sans appeler l'API, champ par champ", async () => {
    const api = new FakeOrganisationApi({ offices: [studio] });
    const result = await new ChangeOfficeFromBrowser(api).execute("a", {
      name: " ",
      ambiance: "marbre",
    });
    expect(api.updated).toEqual([]);
    if (result.ok || result.error.kind !== "invalid") throw new Error("invalid attendu");
    expect(Object.keys(result.error.errors).sort()).toEqual(["ambiance", "name"]);
  });

  it("transmet un refus de l'API (code, message)", async () => {
    const api = new FakeOrganisationApi();
    const result = await new ChangeOfficeFromBrowser(api).execute("absent", { name: "X" });
    expect(result).toMatchObject({ ok: false, error: { kind: "rejected", code: "not_found" } });
  });

  it("transmet l'indisponibilité", async () => {
    const api = new FakeOrganisationApi({ offices: [studio] });
    api.updateFailure = { kind: "unavailable" };
    expect(await new ChangeOfficeFromBrowser(api).execute("a", { name: "X" })).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
  });
});
