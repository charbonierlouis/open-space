import { describe, expect, it } from "vitest";
import { MAX_OFFICE_SEATS, MIN_OFFICE_SEATS } from "@open-space/shared/domain";
import { AMBIANCES, DEFAULT_AMBIANCE } from "../domain/ambiance";
import { AMBIANCE_OPTIONS, OFFICE_SIZES, ambianceLabel } from "./office-options-view";

describe("tailles de pièce", () => {
  it("propose petit, moyen, grand et open space, de 3 à 6 postes", () => {
    expect(OFFICE_SIZES).toEqual([
      { seats: 3, label: "Petit" },
      { seats: 4, label: "Moyen" },
      { seats: 5, label: "Grand" },
      { seats: 6, label: "Open space" },
    ]);
  });

  it("couvre exactement les bornes du domaine", () => {
    expect(OFFICE_SIZES.map((size) => size.seats)).toEqual(
      Array.from(
        { length: MAX_OFFICE_SEATS - MIN_OFFICE_SEATS + 1 },
        (_, index) => MIN_OFFICE_SEATS + index,
      ),
    );
  });
});

describe("ambiances proposées", () => {
  it("décrit chaque ambiance du domaine, une fois, dans l'ordre de la maquette", () => {
    expect(AMBIANCE_OPTIONS.map((option) => option.id)).toEqual([
      "light_wood",
      "gaming",
      "garden",
      "carpet",
    ]);
    expect([...AMBIANCE_OPTIONS.map((option) => option.id)].sort()).toEqual([...AMBIANCES].sort());
  });

  it("nomme les ambiances en français", () => {
    expect(AMBIANCE_OPTIONS.map((option) => option.label)).toEqual([
      "Parquet clair",
      "Salle gaming",
      "Jardin",
      "Moquette",
    ]);
    expect(ambianceLabel("garden")).toBe("Jardin");
  });

  it("donne des couleurs de sol et de mur au format #rrggbb", () => {
    for (const option of AMBIANCE_OPTIONS) {
      expect(option.floor).toMatch(/^#[0-9a-f]{6}$/);
      expect(option.wall).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});

describe("repère sous le nom d'une ambiance", () => {
  it("signale la seule ambiance par défaut", () => {
    expect(
      AMBIANCE_OPTIONS.filter((option) => option.hint).map(({ id, hint }) => [id, hint]),
    ).toEqual([[DEFAULT_AMBIANCE, "Défaut"]]);
  });
});
