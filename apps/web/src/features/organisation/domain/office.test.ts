import { describe, expect, it } from "vitest";
import { MAX_OFFICE_SEATS, MIN_OFFICE_SEATS } from "@open-space/shared/domain";
import { MAX_SEATS, MIN_SEATS, openOffice, updateOffice, type Office } from "./office";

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
