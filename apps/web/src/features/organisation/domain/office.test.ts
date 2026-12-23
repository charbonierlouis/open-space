import { describe, expect, it } from "vitest";
import { MAX_OFFICE_SEATS, MIN_OFFICE_SEATS } from "@open-space/shared/domain";
import {
  MAX_SEATS,
  MIN_SEATS,
  checkOfficeChanges,
  checkOfficeDraft,
  hasProject,
  openOffice,
  setOfficeToolAccess,
  updateOffice,
  type Office,
} from "./office";

const draft = { name: "Open Space", workingDirectory: "open-space", seats: 4 };

const opened = (): Office => {
  const result = openOffice({ id: "office-1", now: 1000 }, draft, []);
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
      kind: "standard",
      name: "Open Space",
      workingDirectory: "open-space",
      seats: 4,
      slot: { x: 0, y: 0 },
      ambiance: "light_wood",
      toolAccess: { mode: "inherit" },
      guidelines: [],
      createdAt: 1000,
      updatedAt: 1000,
    });
  });

  it("place le tout premier bureau à l'origine, avec l'ambiance par défaut", () => {
    expect(opened()).toMatchObject({ slot: { x: 0, y: 0 }, ambiance: "light_wood" });
  });

  it("sans emplacement demandé : premier emplacement libre voisin d'un bureau existant", () => {
    const result = openOffice({ id: "o", now: 1 }, draft, [{ x: 0, y: 0 }]);
    expect(result).toMatchObject({ ok: true, value: { slot: { x: 0, y: -1 } } });
  });

  it("accepte l'emplacement et l'ambiance demandés", () => {
    const result = openOffice(
      { id: "o", now: 1 },
      { ...draft, slot: { x: 1, y: 0 }, ambiance: "garden" },
      [{ x: 0, y: 0 }],
    );
    expect(result).toMatchObject({
      ok: true,
      value: { slot: { x: 1, y: 0 }, ambiance: "garden" },
    });
  });

  it.each([
    ["emplacement pris", { x: 0, y: 0 }, "slot_taken"],
    ["emplacement non voisin", { x: 5, y: 5 }, "slot_not_adjacent"],
  ])("refuse : %s", (_name, slot, code) => {
    const result = openOffice({ id: "o", now: 1 }, { ...draft, slot }, [{ x: 0, y: 0 }]);
    expect(result).toMatchObject({ ok: false, error: { code } });
  });

  it("refuse un emplacement hors bornes ou non entier (invalid, champ slot)", () => {
    for (const slot of [
      { x: 51, y: 0 },
      { x: 0.5, y: 0 },
    ]) {
      expect(openOffice({ id: "o", now: 1 }, { ...draft, slot }, [{ x: 0, y: 0 }])).toMatchObject({
        ok: false,
        error: { code: "invalid", field: "slot" },
      });
    }
  });

  it("refuse une ambiance inconnue (invalid, champ ambiance)", () => {
    expect(openOffice({ id: "o", now: 1 }, { ...draft, ambiance: "marbre" }, [])).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "ambiance" },
    });
  });

  it("rogne le nom et normalise le dossier de travail", () => {
    const result = openOffice(
      { id: "o", now: 1 },
      { ...draft, name: "  Siège  ", workingDirectory: "./a//b/" },
      [],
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
    expect(openOffice({ id: "o", now: 1 }, { ...draft, ...override }, [])).toMatchObject({
      ok: false,
      error: { code: "invalid", field },
    });
  });

  it("accepte 80 caractères et les bornes de places", () => {
    for (const seats of [MIN_SEATS, MAX_SEATS]) {
      expect(
        openOffice({ id: "o", now: 1 }, { ...draft, name: "x".repeat(80), seats }, []).ok,
      ).toBe(true);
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

  it("modifie l'ambiance, jamais l'emplacement", () => {
    const result = updateOffice(opened(), { ambiance: "gaming" }, 5);
    expect(result).toMatchObject({
      ok: true,
      value: { ambiance: "gaming", slot: { x: 0, y: 0 }, updatedAt: 5 },
    });
    expect(updateOffice(opened(), { ambiance: "marbre" }, 5)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "ambiance" },
    });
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

  it("conserve l'ambiance et l'emplacement demandés (forme normalisée)", () => {
    const checked = checkOfficeDraft({ ...draft, ambiance: "carpet", slot: { x: 1, y: 0 } });
    expect(checked).toEqual({
      ok: true,
      value: { ...draft, ambiance: "carpet", slot: { x: 1, y: 0 } },
    });
  });

  it("signale une ambiance ou un emplacement invalides, par champ", () => {
    const checked = checkOfficeDraft({ ...draft, ambiance: "marbre", slot: { x: 99, y: 0 } });
    expect(checked.ok).toBe(false);
    if (!checked.ok) expect(Object.keys(checked.error).sort()).toEqual(["ambiance", "slot"]);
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

describe("bureau sans projet (#138)", () => {
  it("openOffice accepte un projet vide ou fait d'espaces : le bureau est sans projet", () => {
    for (const workingDirectory of ["", "   "]) {
      const result = openOffice({ id: "o", now: 1 }, { ...draft, workingDirectory }, []);
      if (!result.ok) throw new Error(result.error.message);
      expect(result.value.workingDirectory).toBe("");
      expect(hasProject(result.value)).toBe(false);
    }
  });

  it("hasProject : vrai seulement avec un dossier de travail", () => {
    expect(hasProject(opened())).toBe(true);
    expect(hasProject({ workingDirectory: "" })).toBe(false);
  });

  it("checkOfficeDraft accepte l'absence de projet et la normalise en chaîne vide", () => {
    expect(checkOfficeDraft({ ...draft, workingDirectory: "  " })).toMatchObject({
      ok: true,
      value: { workingDirectory: "" },
    });
  });

  it("checkOfficeChanges accepte de vider le projet", () => {
    expect(checkOfficeChanges({ workingDirectory: "  " })).toEqual({
      ok: true,
      value: { workingDirectory: "" },
    });
  });

  it("choisir le projet plus tard : updateOffice passe de vide à un chemin, puis revient à vide", () => {
    const empty = openOffice({ id: "o", now: 1 }, { ...draft, workingDirectory: "" }, []);
    if (!empty.ok) throw new Error(empty.error.message);
    const chosen = updateOffice(empty.value, { workingDirectory: "./boutique/" }, 2);
    if (!chosen.ok) throw new Error(chosen.error.message);
    expect(chosen.value.workingDirectory).toBe("boutique");
    const cleared = updateOffice(chosen.value, { workingDirectory: "" }, 3);
    expect(cleared).toMatchObject({ ok: true, value: { workingDirectory: "" } });
  });

  it("un projet non vide reste validé (relatif, sans ..)", () => {
    expect(checkOfficeDraft({ ...draft, workingDirectory: "../hors" }).ok).toBe(false);
    expect(openOffice({ id: "o", now: 1 }, { ...draft, workingDirectory: "/abs" }, []).ok).toBe(
      false,
    );
  });
});

describe("checkOfficeChanges (modification depuis un formulaire)", () => {
  it("normalise les champs fournis et ne renvoie que ceux-là", () => {
    expect(checkOfficeChanges({ name: " Data ", ambiance: "gaming" })).toEqual({
      ok: true,
      value: { name: "Data", ambiance: "gaming" },
    });
  });

  it("signale toutes les erreurs par champ", () => {
    const result = checkOfficeChanges({ name: " ", ambiance: "marbre", seats: 9 });
    if (result.ok) throw new Error("erreurs attendues");
    expect(Object.keys(result.error).sort()).toEqual(["ambiance", "name", "seats"]);
  });

  it("refuse une modification vide, sous sa propre clé (pas sous le nom)", () => {
    expect(checkOfficeChanges({})).toEqual({
      ok: false,
      error: { changes: "Aucune modification à enregistrer." },
    });
  });
});

describe("bureau du CEO (#87)", () => {
  const ceo = (): Office => ({ ...opened(), kind: "ceo" });

  it("un bureau ouvert par openOffice est toujours standard", () => {
    expect(opened().kind).toBe("standard");
  });

  it.each([
    { name: "Autre nom" },
    { ambiance: "gaming" },
    { seats: 4 },
    { workingDirectory: "autre" },
  ])("refuse de modifier le bureau du CEO : %o", (changes) => {
    expect(updateOffice(ceo(), changes, 2000)).toMatchObject({
      ok: false,
      error: { code: "ceo_office_locked" },
    });
  });
});

describe("accès aux outils d'un bureau (#116)", () => {
  it("un bureau ouvert hérite de tous les outils de l'entreprise", () => {
    expect(opened().toolAccess).toEqual({ mode: "inherit" });
  });

  it("définit l'accès, et seul l'accès (horodatage mis à jour)", () => {
    const office = opened();
    const result = setOfficeToolAccess(
      office,
      { mode: "explicit", toolIds: ["a"] },
      ["a", "b"],
      2000,
    );
    expect(result).toEqual({
      ok: true,
      value: { ...office, toolAccess: { mode: "explicit", toolIds: ["a"] }, updatedAt: 2000 },
    });
  });

  it("repasser en inherit", () => {
    const office = {
      ...opened(),
      toolAccess: { mode: "explicit", toolIds: ["a"] } as const,
    };
    expect(setOfficeToolAccess(office, { mode: "inherit" }, [], 2000)).toMatchObject({
      ok: true,
      value: { toolAccess: { mode: "inherit" } },
    });
  });

  it("le bureau du CEO n'a pas d'outils : accès verrouillé", () => {
    expect(
      setOfficeToolAccess({ ...opened(), kind: "ceo" }, { mode: "inherit" }, [], 2000),
    ).toMatchObject({ ok: false, error: { code: "ceo_office_locked" } });
  });

  it("refuse une sélection qui sort des outils de l'entreprise (422), nommant l'outil", () => {
    const result = setOfficeToolAccess(
      opened(),
      { mode: "explicit", toolIds: ["a", "x"] },
      ["a"],
      2000,
    );
    expect(result).toMatchObject({ ok: false, error: { code: "invalid", field: "toolIds" } });
    expect(!result.ok && result.error.message).toContain("x");
  });

  it("le refus du CEO (409) passe avant l'inclusion (422)", () => {
    expect(
      setOfficeToolAccess(
        { ...opened(), kind: "ceo" },
        { mode: "explicit", toolIds: ["x"] },
        [],
        2000,
      ),
    ).toMatchObject({ ok: false, error: { code: "ceo_office_locked" } });
  });
});
