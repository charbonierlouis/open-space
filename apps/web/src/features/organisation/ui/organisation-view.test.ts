import { describe, expect, it } from "vitest";
import { MAX_OFFICE_SEATS, MIN_OFFICE_SEATS } from "@open-space/shared/domain";
import {
  DEFAULT_FORM,
  UNAVAILABLE_TITLE,
  describeOpenFailure,
  draftFromForm,
  focusedOfficeSummary,
  refusedSlot,
} from "./organisation-view";

describe("draftFromForm", () => {
  it("assemble nom, projet, postes et ambiance", () => {
    expect(
      draftFromForm({ name: "A", workingDirectory: "a", seats: 4, ambiance: "garden" }),
    ).toEqual({ name: "A", workingDirectory: "a", seats: 4, ambiance: "garden" });
  });

  it("propose un formulaire vide avec des postes valides et le parquet clair", () => {
    expect(DEFAULT_FORM.name).toBe("");
    expect(DEFAULT_FORM.workingDirectory).toBe("");
    expect(DEFAULT_FORM.seats).toBeGreaterThanOrEqual(MIN_OFFICE_SEATS);
    expect(DEFAULT_FORM.seats).toBeLessThanOrEqual(MAX_OFFICE_SEATS);
    expect(DEFAULT_FORM.ambiance).toBe("light_wood");
  });

  it("ajoute l'emplacement choisi au brouillon", () => {
    expect(draftFromForm(DEFAULT_FORM, { x: 2, y: -1 }).slot).toEqual({ x: 2, y: -1 });
  });

  it("sans emplacement, le brouillon n'a pas de clé slot (premier emplacement libre)", () => {
    expect("slot" in draftFromForm(DEFAULT_FORM)).toBe(false);
    expect("slot" in draftFromForm(DEFAULT_FORM, null)).toBe(false);
  });
});

describe("describeOpenFailure", () => {
  it("affiche les erreurs de validation sous chaque champ", () => {
    expect(
      describeOpenFailure({ kind: "invalid", errors: { name: "Nom requis.", seats: "3 à 6." } }),
    ).toEqual({ fields: { name: "Nom requis.", seats: "3 à 6." }, form: null });
  });

  it("rattache l'erreur de l'API à son champ quand il est connu", () => {
    expect(
      describeOpenFailure({
        kind: "rejected",
        code: "invalid",
        message: "Projet refusé.",
        field: "workingDirectory",
      }),
    ).toEqual({ fields: { workingDirectory: "Projet refusé." }, form: null });
  });

  it("affiche en tête de formulaire l'erreur de l'API sans champ connu", () => {
    expect(
      describeOpenFailure({ kind: "rejected", code: "office_full", message: "Bureau plein." }),
    ).toEqual({ fields: {}, form: "Bureau plein." });
    expect(
      describeOpenFailure({ kind: "rejected", code: "invalid", message: "X.", field: "autre" }),
    ).toEqual({ fields: {}, form: "X." });
  });

  it("un emplacement hors bornes (invalid, champ slot) affiche le message du serveur en général", () => {
    const message = "L'emplacement doit avoir des coordonnées entières de -50 à 50.";
    expect(
      describeOpenFailure({ kind: "rejected", code: "invalid", message, field: "slot" }),
    ).toEqual({ fields: {}, form: message });
  });

  it("explique un emplacement pris ou non relié en français clair, sans le code", () => {
    for (const code of ["slot_taken", "slot_not_adjacent", "floor_full"]) {
      const view = describeOpenFailure({ kind: "rejected", code, message: "Message du serveur." });
      expect(view.fields).toEqual({});
      expect(view.form).not.toBe("Message du serveur.");
      expect(view.form).not.toContain(code);
    }
  });

  it("dit que le plan est à jour et que le plus proche est choisi après un refus d'emplacement", () => {
    for (const code of ["slot_taken", "slot_not_adjacent"]) {
      const view = describeOpenFailure({ kind: "rejected", code, message: "x" });
      expect(view.form).toMatch(/plan est à jour/);
      expect(view.form).toMatch(/validez à nouveau/);
    }
  });

  it("explique l'indisponibilité, en précisant que le bureau a peut-être été créé", () => {
    const view = describeOpenFailure({ kind: "unavailable" });
    expect(view.fields).toEqual({});
    expect(view.form).toContain(UNAVAILABLE_TITLE);
    expect(view.form).toMatch(/peut-être été créé/);
  });

  it("explique que les données ne sont pas prêtes, sans prétendre que le bureau a été créé", () => {
    const view = describeOpenFailure({ kind: "not_ready" });
    expect(view.fields).toEqual({});
    expect(view.form).toBe("Données indisponibles : réessayez quand la liste est chargée.");
    expect(view.form).not.toMatch(/peut-être/);
  });
});

describe("focusedOfficeSummary (pilule du bureau ciblé)", () => {
  it("indique le nom et les postes occupés", () => {
    expect(focusedOfficeSummary("Studio Web", 3, 6)).toBe("Studio Web · 3/6 postes");
  });

  it("accorde « poste » au singulier", () => {
    expect(focusedOfficeSummary("Solo", 0, 1)).toBe("Solo · 0/1 poste");
  });
});

describe("refusedSlot : l'emplacement refusé, pour proposer le plus proche (#43)", () => {
  const slot = { x: 2, y: -1 };
  const refusal = (code: string) =>
    ({ kind: "rejected", code, message: "Message du serveur." }) as const;

  it("rend l'emplacement refusé (pris, non relié), sinon null", () => {
    for (const code of ["slot_taken", "slot_not_adjacent"]) {
      expect(refusedSlot(slot, { ok: false, error: refusal(code) })).toBe(slot);
    }
    expect(refusedSlot(slot, { ok: false, error: refusal("office_full") })).toBeNull();
    expect(refusedSlot(slot, { ok: false, error: { kind: "unavailable" } })).toBeNull();
    expect(refusedSlot(slot, { ok: true, value: {} })).toBeNull();
    expect(refusedSlot(null, { ok: false, error: refusal("slot_taken") })).toBeNull();
  });
});
