import { MAX_CEO_REASON_LENGTH } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import { createRecruitmentProposal } from "./recruitment-proposal";

const draft = { profileId: "reviewer", officeId: "office-1", reason: " Personne ne relit. " };
const office = officeFixture({ id: "office-1", seats: 2 });
const code = (result: ReturnType<typeof createRecruitmentProposal>) =>
  result.ok ? "ok" : result.error.code;

describe("createRecruitmentProposal", () => {
  it("garde le métier du catalogue et rogne la raison", () => {
    expect(createRecruitmentProposal(draft, office, [agentFixture()])).toEqual({
      ok: true,
      value: {
        profileId: "reviewer",
        jobTitle: "Relectrice de code",
        officeId: "office-1",
        reason: "Personne ne relit.",
      },
    });
  });

  it("refuse un profil hors du catalogue intégré, sans recopier la valeur reçue", () => {
    const result = createRecruitmentProposal({ ...draft, profileId: "pirate" }, office, []);
    expect(code(result)).toBe("unknown_reference");
    expect(!result.ok && result.error.message).not.toContain("pirate");
  });

  it("refuse un bureau introuvable, celui du CEO ou un bureau plein", () => {
    expect(code(createRecruitmentProposal(draft, null, []))).toBe("unknown_reference");
    const ceoOffice = officeFixture({ id: "office-1", kind: "ceo" });
    expect(code(createRecruitmentProposal(draft, ceoOffice, []))).toBe("ceo_office_no_hiring");
    const full = [agentFixture({ id: "a" }), agentFixture({ id: "b" })];
    expect(code(createRecruitmentProposal(draft, office, full))).toBe("office_full");
  });

  it("ne compte que les agents du bureau proposé", () => {
    const elsewhere = ["a", "b"].map((id) => agentFixture({ id, officeId: "office-2" }));
    expect(code(createRecruitmentProposal(draft, office, elsewhere))).toBe("ok");
  });

  it("refuse un profil déjà embauché, même dans un autre bureau", () => {
    const hired = agentFixture({ officeId: "office-2", profileId: "reviewer" });
    expect(code(createRecruitmentProposal(draft, office, [hired]))).toBe("profile_already_hired");
  });

  it("borne la raison", () => {
    for (const reason of ["  ", "x".repeat(MAX_CEO_REASON_LENGTH + 1)]) {
      expect(code(createRecruitmentProposal({ ...draft, reason }, office, []))).toBe("invalid");
    }
  });
});
