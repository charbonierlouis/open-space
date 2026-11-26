import { describe, expect, it } from "vitest";
import { FakeOrganisationApi } from "./fake-organisation-api";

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
