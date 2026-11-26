import { describe, expect, it } from "vitest";
import { FakeOrganisationApi } from "../../../testing/fake-organisation-api";
import { officeFixture } from "../../../testing/organisation-fixtures";
import { CloseOfficeFromBrowser } from "./close-office-from-browser";

const studio = officeFixture({ id: "a" });

describe("CloseOfficeFromBrowser", () => {
  it("ferme un bureau sans agent", async () => {
    const api = new FakeOrganisationApi({ offices: [studio] });
    expect(await new CloseOfficeFromBrowser(api).execute("a", 0)).toEqual({
      ok: true,
      value: undefined,
    });
    expect(api.closed).toEqual(["a"]);
  });

  it("refuse sans appeler l'API un bureau dont on sait qu'il a des agents (règle du domaine)", async () => {
    const api = new FakeOrganisationApi({ offices: [studio] });
    const result = await new CloseOfficeFromBrowser(api).execute("a", 2);
    expect(api.closed).toEqual([]);
    expect(result).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "office_not_empty" },
    });
  });

  it("affiche le refus de l'API (tâches restantes que le navigateur ne connaît pas)", async () => {
    const api = new FakeOrganisationApi({ offices: [studio] });
    api.closeFailure = {
      kind: "rejected",
      code: "office_not_empty",
      message: "Le bureau a encore des agents ou des tâches.",
    };
    expect(await new CloseOfficeFromBrowser(api).execute("a", 0)).toEqual({
      ok: false,
      error: {
        kind: "rejected",
        code: "office_not_empty",
        message: "Le bureau a encore des agents ou des tâches.",
      },
    });
  });

  it("transmet l'indisponibilité", async () => {
    const api = new FakeOrganisationApi({ offices: [studio] });
    api.closeFailure = { kind: "unavailable" };
    expect(await new CloseOfficeFromBrowser(api).execute("a", 0)).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
  });
});
