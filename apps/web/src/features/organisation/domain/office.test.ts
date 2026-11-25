import { describe, expect, it } from "vitest";
import { MAX_OFFICE_SEATS, MIN_OFFICE_SEATS } from "@open-space/shared/domain";
import {
  MAX_SEATS,
  MIN_SEATS,
  checkOfficeDraft,
  openOffice,
  updateOffice,
  type Office,
} from "./office";

const draft = { name: "Open Space", workingDirectory: "open-space", seats: 4 };

const opened = (): Office => {
  const result = openOffice({ id: "office-1", now: 1000 }, draft);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

describe("openOffice", () => {
  it("expose les bornes de places (alignées sur la scène)", () => {
    expect([MIN_SEATS, MAX_SEATS]).toEqual([MIN_OFFICE_SEATS, MAX_OFFICE_SEATS]);
    expect(MIN_SEATS).toBe(3);
    expect(MAX_SEATS).toBe(6);
  });

  it("crée un bureau avec identifiant et horodatages fournis", () => {
    expect(opened()).toEqual({
      id: "office-1",
      name: "Open Space",
      workingDirectory: "open-space",
      seats: 4,
      createdAt: 1000,
      updatedAt: 1000,
    });
  });

  it("rogne le nom et normalise le dossier de travail", () => {
    const result = openOffice(
      { id: "o", now: 1 },
      { ...draft, name: "  Siège  ", workingDirectory: "./a//b/" },
    );
    expect(result).toMatchObject({ ok: true, value: { name: "Siège", workingDirectory: "a/b" } });
  });

  it.each([
    ["nom vide", { name: "   " }, "name"],
    ["nom de 81 caractères", { name: "x".repeat(81) }, "name"],
    ["dossier absolu", { workingDirectory: "/tmp" }, "workingDirectory"],
    ["places sous le minimum", { seats: MIN_SEATS - 1 }, "seats"],
    ["places au-dessus du maximum", { seats: MAX_SEATS + 1 }, "seats"],
    ["places non entières", { seats: 3.5 }, "seats"],
    ["places NaN", { seats: Number.NaN }, "seats"],
  ])("refuse : %s", (_name, override, field) => {
    expect(openOffice({ id: "o", now: 1 }, { ...draft, ...override })).toMatchObject({
      ok: false,
      error: { code: "invalid", field },
    });
  });

  it("accepte 80 caractères et les bornes de places", () => {
    for (const seats of [MIN_SEATS, MAX_SEATS]) {
      expect(openOffice({ id: "o", now: 1 }, { ...draft, name: "x".repeat(80), seats }).ok).toBe(
        true,
      );
    }
  });
});

describe("updateOffice", () => {
  it("ne change que les champs fournis et met à jour updatedAt", () => {
    const result = updateOffice(opened(), { seats: 6 }, 2000);
    expect(result).toMatchObject({
      ok: true,
      value: { name: "Open Space", seats: 6, createdAt: 1000, updatedAt: 2000 },
    });
  });

  it("valide les champs fournis", () => {
    expect(updateOffice(opened(), { name: "" }, 2000)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "name" },
    });
    expect(updateOffice(opened(), { workingDirectory: "../x" }, 2000).ok).toBe(false);
    expect(updateOffice(opened(), { seats: 9 }, 2000).ok).toBe(false);
  });

  it("modifie le nom et le dossier", () => {
    expect(updateOffice(opened(), { name: " Neuf ", workingDirectory: "x/" }, 5)).toMatchObject({
      ok: true,
      value: { name: "Neuf", workingDirectory: "x" },
    });
  });
});

describe("checkOfficeDraft", () => {
  it("accepte un brouillon valide et renvoie la forme normalisée", () => {
    const checked = checkOfficeDraft({
      name: "  Studio  ",
      workingDirectory: "./apps//web/",
      seats: 5,
    });
    expect(checked).toEqual({
      ok: true,
      value: { name: "Studio", workingDirectory: "apps/web", seats: 5 },
    });
  });

  it("signale chaque champ invalide à la fois (pas seulement le premier)", () => {
    const checked = checkOfficeDraft({ name: " ", workingDirectory: "/etc", seats: 9 });
    expect(checked.ok).toBe(false);
    if (checked.ok) return;
    expect(Object.keys(checked.error).sort()).toEqual(["name", "seats", "workingDirectory"]);
    expect(checked.error.workingDirectory).toMatch(/relatif/);
    expect(checked.error.seats).toContain(`de ${MIN_OFFICE_SEATS} à ${MAX_OFFICE_SEATS}`);
    // Le champ du formulaire s'appelle « Nombre de postes » : le message parle de postes.
    expect(checked.error.seats).toMatch(/postes/);
    expect(checked.error.seats).not.toMatch(/places/);
  });

  it("refuse un nombre de places non entier ou NaN, et les bornes dépassées", () => {
    for (const seats of [Number.NaN, 4.5, MIN_OFFICE_SEATS - 1, MAX_OFFICE_SEATS + 1]) {
      const checked = checkOfficeDraft({ ...draft, seats });
      expect(checked.ok).toBe(false);
    }
    expect(checkOfficeDraft({ ...draft, seats: MIN_OFFICE_SEATS }).ok).toBe(true);
    expect(checkOfficeDraft({ ...draft, seats: MAX_OFFICE_SEATS }).ok).toBe(true);
  });

  it("ne signale que les champs en erreur", () => {
    const checked = checkOfficeDraft({ ...draft, name: "" });
    expect(checked.ok).toBe(false);
    if (!checked.ok) expect(Object.keys(checked.error)).toEqual(["name"]);
  });
});
