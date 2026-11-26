import { describe, expect, it } from "vitest";
import { FakeOrganisationApi } from "../../../testing/fake-organisation-api";
import { OpenOfficeFromBrowser } from "./open-office-from-browser";

const draft = { name: "Studio", workingDirectory: "apps/web", seats: 4 };

describe("OpenOfficeFromBrowser", () => {
  it("envoie le brouillon normalisé à l'API et renvoie le bureau créé", async () => {
    const api = new FakeOrganisationApi();
    const result = await new OpenOfficeFromBrowser(api).execute({
      name: "  Studio ",
      workingDirectory: "./apps//web/",
      seats: 4,
    });
    expect(api.created).toEqual([draft]);
    expect(result.ok && result.value).toMatchObject({ id: "office-1", ...draft });
  });

  it("transmet l'emplacement et l'ambiance choisis", async () => {
    const api = new FakeOrganisationApi();
    await new OpenOfficeFromBrowser(api).execute({
      ...draft,
      slot: { x: 1, y: 0 },
      ambiance: "gaming",
    });
    expect(api.created).toEqual([{ ...draft, slot: { x: 1, y: 0 }, ambiance: "gaming" }]);
  });

  it("refuse une ambiance ou un emplacement invalides sans appeler l'API", async () => {
    const api = new FakeOrganisationApi();
    const result = await new OpenOfficeFromBrowser(api).execute({
      ...draft,
      ambiance: "marbre",
      slot: { x: 99, y: 0 },
    });
    expect(api.created).toEqual([]);
    if (result.ok || result.error.kind !== "invalid") throw new Error("invalid attendu");
    expect(Object.keys(result.error.errors).sort()).toEqual(["ambiance", "slot"]);
  });

  it("affiche le refus d'emplacement de l'API (pris ou non voisin)", async () => {
    const api = new FakeOrganisationApi();
    api.createFailure = {
      kind: "rejected",
      code: "slot_taken",
      message: "Cet emplacement est déjà occupé.",
      field: "slot",
    };
    expect(
      await new OpenOfficeFromBrowser(api).execute({ ...draft, slot: { x: 0, y: 0 } }),
    ).toEqual({
      ok: false,
      error: {
        kind: "rejected",
        code: "slot_taken",
        message: "Cet emplacement est déjà occupé.",
        field: "slot",
      },
    });
  });

  it("refuse un brouillon invalide sans appeler l'API, avec une erreur par champ", async () => {
    const api = new FakeOrganisationApi();
    const result = await new OpenOfficeFromBrowser(api).execute({
      name: "",
      workingDirectory: "/abs",
      seats: 2,
    });
    expect(api.created).toEqual([]);
    expect(result.ok).toBe(false);
    if (result.ok || result.error.kind !== "invalid") throw new Error("invalid attendu");
    expect(Object.keys(result.error.errors).sort()).toEqual(["name", "seats", "workingDirectory"]);
  });

  it("transmet l'erreur de l'API (message et champ) pour l'afficher", async () => {
    const api = new FakeOrganisationApi();
    api.createFailure = {
      kind: "rejected",
      code: "invalid",
      message: "Le nom est déjà pris.",
      field: "name",
    };
    expect(await new OpenOfficeFromBrowser(api).execute(draft)).toEqual({
      ok: false,
      error: { kind: "rejected", code: "invalid", message: "Le nom est déjà pris.", field: "name" },
    });
  });

  it("omet le champ quand l'erreur de l'API n'en porte pas", async () => {
    const api = new FakeOrganisationApi();
    api.createFailure = { kind: "rejected", code: "bad_request", message: "Requête invalide." };
    expect(await new OpenOfficeFromBrowser(api).execute(draft)).toEqual({
      ok: false,
      error: { kind: "rejected", code: "bad_request", message: "Requête invalide." },
    });
  });

  it("signale « indisponible » quand l'API l'est", async () => {
    const api = new FakeOrganisationApi();
    api.createFailure = { kind: "unavailable" };
    expect(await new OpenOfficeFromBrowser(api).execute(draft)).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
  });
});
