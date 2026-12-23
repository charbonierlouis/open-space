import { describe, expect, it } from "vitest";
import { officeFixture } from "../../../testing/organisation-fixtures";
import {
  MAX_OFFICE_GUIDELINES,
  MAX_OFFICE_GUIDELINE_LENGTH,
  OFFICE_GUIDELINE_LIMIT_MESSAGE,
  addOfficeGuideline,
  checkOfficeGuidelineText,
  removeOfficeGuideline,
  reviseOfficeGuideline,
} from "./office-guideline";

const EMPTY_MESSAGE = "La consigne est vide. Écrivez une règle, puis enregistrez.";
const invalidText = (message: string) => ({
  ok: false,
  error: { code: "invalid", field: "text", message },
});

const full = () =>
  officeFixture({
    guidelines: Array.from({ length: MAX_OFFICE_GUIDELINES }, (_, index) => ({
      id: `g-${index}`,
      text: `Règle ${index}`,
    })),
  });

describe("texte d'une consigne de bureau", () => {
  it("est borné à 500 caractères, 20 consignes par bureau", () => {
    expect([MAX_OFFICE_GUIDELINES, MAX_OFFICE_GUIDELINE_LENGTH]).toEqual([20, 500]);
  });

  it("perd ses espaces de début et de fin", () => {
    expect(checkOfficeGuidelineText("  TDD obligatoire \n")).toEqual({
      ok: true,
      value: "TDD obligatoire",
    });
  });

  it.each(["", "   ", "\n\t "])("refuse un texte vide ou fait d'espaces (%j)", (raw) => {
    expect(checkOfficeGuidelineText(raw)).toEqual(invalidText(EMPTY_MESSAGE));
  });

  it("accepte 500 caractères, espaces autour non comptés", () => {
    const text = "a".repeat(500);
    expect(checkOfficeGuidelineText(` ${text} `)).toEqual({ ok: true, value: text });
  });

  it("refuse 501 caractères au singulier, 512 au pluriel", () => {
    expect(checkOfficeGuidelineText("a".repeat(501))).toEqual(
      invalidText("La consigne dépasse 500 caractères. Raccourcissez-la de 1 caractère."),
    );
    expect(checkOfficeGuidelineText("a".repeat(512))).toEqual(
      invalidText("La consigne dépasse 500 caractères. Raccourcissez-la de 12 caractères."),
    );
  });
});

describe("addOfficeGuideline", () => {
  it("ajoute à la suite (ordre de création), texte normalisé, sans muter le bureau", () => {
    const office = officeFixture({ guidelines: [{ id: "g-1", text: "TDD" }] });
    const added = addOfficeGuideline(office, { id: "g-2", text: " DDD " }, 50);
    expect(added).toEqual({
      ok: true,
      value: {
        ...office,
        guidelines: [
          { id: "g-1", text: "TDD" },
          { id: "g-2", text: "DDD" },
        ],
        updatedAt: 50,
      },
    });
    expect(office.guidelines).toHaveLength(1);
  });

  it("refuse un texte invalide", () => {
    expect(addOfficeGuideline(officeFixture(), { id: "g", text: " " }, 2)).toEqual(
      invalidText(EMPTY_MESSAGE),
    );
  });

  it("refuse la 21e consigne en indiquant la limite", () => {
    expect(OFFICE_GUIDELINE_LIMIT_MESSAGE).toBe(
      "Limite de 20 consignes atteinte. Supprimez-en une pour en ajouter.",
    );
    expect(addOfficeGuideline(full(), { id: "g-21", text: "De trop" }, 2)).toEqual({
      ok: false,
      error: { code: "guideline_limit_reached", message: OFFICE_GUIDELINE_LIMIT_MESSAGE },
    });
  });
});

describe("reviseOfficeGuideline", () => {
  const office = officeFixture({
    guidelines: [
      { id: "g-1", text: "TDD" },
      { id: "g-2", text: "DDD" },
    ],
  });

  it("remplace le texte à la même place, même dans un bureau plein", () => {
    expect(reviseOfficeGuideline(office, "g-1", " Tests d'abord ", 9)).toMatchObject({
      ok: true,
      value: {
        updatedAt: 9,
        guidelines: [
          { id: "g-1", text: "Tests d'abord" },
          { id: "g-2", text: "DDD" },
        ],
      },
    });
    expect(reviseOfficeGuideline(full(), "g-0", "Autre", 9).ok).toBe(true);
  });

  it("refuse un texte invalide", () => {
    expect(reviseOfficeGuideline(office, "g-1", "", 9)).toEqual(invalidText(EMPTY_MESSAGE));
  });

  it("refuse une consigne absente", () => {
    expect(reviseOfficeGuideline(office, "absente", "Texte", 9)).toEqual({
      ok: false,
      error: { code: "not_found", message: "Consigne introuvable." },
    });
  });
});

describe("removeOfficeGuideline", () => {
  const office = officeFixture({
    guidelines: [
      { id: "g-1", text: "TDD" },
      { id: "g-2", text: "DDD" },
    ],
  });

  it("retire la seule consigne visée", () => {
    expect(removeOfficeGuideline(office, "g-1", 9)).toMatchObject({
      ok: true,
      value: { updatedAt: 9, guidelines: [{ id: "g-2", text: "DDD" }] },
    });
  });

  it("refuse une consigne absente", () => {
    expect(removeOfficeGuideline(office, "absente", 9)).toMatchObject({
      ok: false,
      error: { code: "not_found", message: "Consigne introuvable." },
    });
  });
});

describe("le bureau du CEO n'a pas de consigne", () => {
  const ceo = officeFixture({ kind: "ceo", guidelines: [{ id: "g-1", text: "TDD" }] });

  it.each([
    ["ajout", () => addOfficeGuideline(ceo, { id: "g", text: "Texte" }, 2)],
    ["modification", () => reviseOfficeGuideline(ceo, "g-1", "Texte", 2)],
    ["suppression", () => removeOfficeGuideline(ceo, "g-1", 2)],
  ])("refuse l'écriture : %s", (_label, write) => {
    expect(write()).toMatchObject({ ok: false, error: { code: "ceo_office_locked" } });
  });
});
