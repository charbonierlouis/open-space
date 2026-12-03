import {
  MAX_STEP_VERDICT_COMMENT_LENGTH,
  MISSING_VERDICT_COMMENT,
} from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { checkOutcome, readStepVerdict } from "./step-verdict";

const MISSING = { outcome: "ko", comment: MISSING_VERDICT_COMMENT, missing: true };

describe("readStepVerdict", () => {
  it("absent : pas de verdict (étape de travail)", () => {
    expect(readStepVerdict(undefined)).toBeUndefined();
  });

  it("un verdict bien formé est conservé", () => {
    expect(readStepVerdict({ outcome: "ok", comment: "Bon.", missing: false })).toEqual({
      outcome: "ok",
      comment: "Bon.",
      missing: false,
    });
    expect(readStepVerdict({ outcome: "ko", comment: "Corriger.", missing: false })).toEqual({
      outcome: "ko",
      comment: "Corriger.",
      missing: false,
    });
    expect(readStepVerdict({ outcome: "ko", comment: "x", missing: true })).toEqual({
      outcome: "ko",
      comment: "x",
      missing: true,
    });
  });

  it("n'accepte que les champs connus (les autres sont écartés)", () => {
    expect(readStepVerdict({ outcome: "ok", comment: "c", missing: false, extra: 1 })).toEqual({
      outcome: "ok",
      comment: "c",
      missing: false,
    });
  });

  it.each([
    ["null", null],
    ["une chaîne", "ok"],
    ["un tableau", []],
    ["issue inconnue", { outcome: "maybe", comment: "c", missing: false }],
    ["issue absente", { comment: "c", missing: false }],
    ["commentaire non textuel", { outcome: "ok", comment: 3, missing: false }],
    [
      "commentaire trop long",
      {
        outcome: "ko",
        comment: "x".repeat(MAX_STEP_VERDICT_COMMENT_LENGTH + 1),
        missing: false,
      },
    ],
    ["missing non booléen", { outcome: "ko", comment: "c", missing: "oui" }],
    ["missing absent", { outcome: "ok", comment: "c" }],
    ["ok avec missing", { outcome: "ok", comment: "c", missing: true }],
  ])("mal formé (%s) : KO manquant, jamais un OK", (_name, raw) => {
    expect(readStepVerdict(raw)).toEqual(MISSING);
  });

  it("accepte un commentaire à la longueur maximale", () => {
    const comment = "x".repeat(MAX_STEP_VERDICT_COMMENT_LENGTH);
    expect(readStepVerdict({ outcome: "ok", comment, missing: false })).toEqual({
      outcome: "ok",
      comment,
      missing: false,
    });
  });
});

describe("checkOutcome", () => {
  it("contrôle sans verdict : KO manquant, jamais un OK", () => {
    expect(checkOutcome("check", undefined)).toEqual(MISSING);
  });

  it("contrôle avec verdict : le verdict reçu", () => {
    const ok = { outcome: "ok", comment: "Bon.", missing: false } as const;
    expect(checkOutcome("check", ok)).toEqual(ok);
  });

  it("étape de travail : aucun verdict, même si le bridge en envoie un", () => {
    expect(checkOutcome("work", undefined)).toBeUndefined();
    expect(
      checkOutcome("work", { outcome: "ok", comment: "Bon.", missing: false }),
    ).toBeUndefined();
  });
});
