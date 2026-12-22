import { MAX_CEO_REASON_LENGTH } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { recruitmentContext } from "../../../testing/ceo-chat-fixtures";
import { validateCeoRecruitmentProposal } from "./ceo-recruitment-proposal";

const valid = { profileId: "reviewer", officeId: "o1", reason: "Personne ne relit le code." };
const context = recruitmentContext();

const refused = (raw: unknown, on = context) => {
  const verdict = validateCeoRecruitmentProposal(raw, on);
  expect(verdict.ok).toBe(false);
  return verdict.ok ? "" : verdict.message;
};

describe("validateCeoRecruitmentProposal", () => {
  it("accepte un profil recrutable dans un bureau qui a une place", () => {
    expect(validateCeoRecruitmentProposal(valid, context)).toEqual({
      ok: true,
      proposal: { kind: "recruitment", ...valid },
    });
  });

  it("retire les champs superflus, rogne et neutralise la raison", () => {
    const verdict = validateCeoRecruitmentProposal(
      { ...valid, reason: "  Relire\u0007  ", name: "Bob", kind: "routine" },
      context,
    );
    expect(verdict).toEqual({
      ok: true,
      proposal: { kind: "recruitment", ...valid, reason: "Relire[U+0007]" },
    });
  });

  it.each([null, "texte", 3, []])("refuse %j, qui n'est pas un objet", (raw) => {
    refused(raw);
  });

  it.each([undefined, "", "   ", 3, "x".repeat(MAX_CEO_REASON_LENGTH + 1)])(
    "refuse la raison %j",
    (reason) => {
      refused({ ...valid, reason });
    },
  );

  it("refuse un profil hors de la liste (inconnu ou déjà embauché) sans le recopier", () => {
    expect(refused({ ...valid, profileId: "INJECTION-42" })).not.toContain("INJECTION-42");
  });

  it("refuse un bureau inconnu sans le recopier", () => {
    expect(refused({ ...valid, officeId: "INJECTION-42" })).not.toContain("INJECTION-42");
  });

  it("refuse un bureau plein, sans recopier son identifiant", () => {
    expect(refused({ ...valid, officeId: "o2" })).not.toContain("o2");
  });

  it("refuse un bureau dont les places sont inconnues", () => {
    refused(
      valid,
      recruitmentContext({ offices: [{ officeId: "o1", name: "Studio", project: "" }] }),
    );
  });

  it("refuse tout quand le site n'a transmis aucun profil", () => {
    refused(valid, recruitmentContext({ recruitableProfiles: undefined }));
  });
});
