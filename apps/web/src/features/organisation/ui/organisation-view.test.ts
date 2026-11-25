import { describe, expect, it } from "vitest";
import { MAX_OFFICE_SEATS, MIN_OFFICE_SEATS } from "@open-space/shared/domain";
import {
  DEFAULT_FORM,
  UNAVAILABLE_TITLE,
  describeOpenFailure,
  draftFromForm,
  focusedOfficeSummary,
  headcountLabel,
} from "./organisation-view";

describe("draftFromForm", () => {
  it("convertit les places saisies en nombre", () => {
    expect(draftFromForm({ name: "A", workingDirectory: "a", seats: "4" })).toEqual({
      name: "A",
      workingDirectory: "a",
      seats: 4,
    });
  });

  it("laisse NaN une saisie vide ou illisible (le domaine la refusera)", () => {
    expect(draftFromForm({ ...DEFAULT_FORM, seats: "" }).seats).toBeNaN();
    expect(draftFromForm({ ...DEFAULT_FORM, seats: "  " }).seats).toBeNaN();
    expect(draftFromForm({ ...DEFAULT_FORM, seats: "abc" }).seats).toBeNaN();
    expect(draftFromForm({ ...DEFAULT_FORM, seats: "4.5" }).seats).toBe(4.5);
  });

  it("propose un formulaire vide avec un nombre de places valide", () => {
    expect(DEFAULT_FORM.name).toBe("");
    expect(DEFAULT_FORM.workingDirectory).toBe("");
    const seats = Number(DEFAULT_FORM.seats);
    expect(seats).toBeGreaterThanOrEqual(MIN_OFFICE_SEATS);
    expect(seats).toBeLessThanOrEqual(MAX_OFFICE_SEATS);
  });
});

describe("headcountLabel", () => {
  it("accorde agent(s) et poste(s)", () => {
    expect(headcountLabel(0, 3)).toBe("0 agent · 3 postes");
    expect(headcountLabel(1, 4)).toBe("1 agent · 4 postes");
    expect(headcountLabel(2, 6)).toBe("2 agents · 6 postes");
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
        message: "Dossier refusé.",
        field: "workingDirectory",
      }),
    ).toEqual({ fields: { workingDirectory: "Dossier refusé." }, form: null });
  });

  it("affiche en tête de formulaire l'erreur de l'API sans champ connu", () => {
    expect(describeOpenFailure({ kind: "rejected", message: "Bureau plein." })).toEqual({
      fields: {},
      form: "Bureau plein.",
    });
    expect(describeOpenFailure({ kind: "rejected", message: "X.", field: "autre" })).toEqual({
      fields: {},
      form: "X.",
    });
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

  it("nomme le message de repli « Données indisponibles »", () => {
    expect(UNAVAILABLE_TITLE).toBe("Données indisponibles");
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
