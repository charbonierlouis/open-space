import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import { CEO_OFFICE_BADGE, officeBadge } from "./ceo-office-badge";
import { toOfficeCards } from "./office-cards-view";

describe("badge du bureau du CEO (#89)", () => {
  it("« Bureau du CEO · ne se modifie pas »", () => {
    expect(CEO_OFFICE_BADGE).toBe("Bureau du CEO · ne se modifie pas");
  });

  it("seul le bureau du CEO porte le badge", () => {
    expect(officeBadge({ kind: "ceo" })).toBe(CEO_OFFICE_BADGE);
    expect(officeBadge({ kind: "standard" })).toBeNull();
  });

  it("la carte du bureau du CEO a le badge et aucune action de modification", () => {
    const ceo = officeFixture({ id: "c", kind: "ceo", workingDirectory: "", seats: 6 });
    const [card, standard] = toOfficeCards([ceo, officeFixture({ id: "s" })], {
      c: [agentFixture({ id: "x", kind: "ceo", officeId: "c" })],
    });
    expect(card).toMatchObject({ badge: CEO_OFFICE_BADGE, editable: false, canClose: false });
    expect(standard).toMatchObject({ badge: null, editable: true });
  });

  it("pas de « 1 / 6 postes » sur la carte du CEO (un seul poste, le sien) : le badge suffit", () => {
    const ceo = officeFixture({ id: "c", kind: "ceo", workingDirectory: "", seats: 6 });
    const [card, standard] = toOfficeCards([ceo, officeFixture({ id: "s", seats: 4 })], {
      c: [agentFixture({ id: "x", kind: "ceo", officeId: "c" })],
    });
    expect(card!.seatsLabel).toBeNull();
    expect(standard!.seatsLabel).toBe("0 / 4 postes");
  });
});
