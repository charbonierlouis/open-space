import { describe, expect, it } from "vitest";
import { listKeyTarget } from "./deliverable-list-keys";

describe("listKeyTarget : navigation au clavier dans la liste des livrables", () => {
  it("flèche bas et haut déplacent d'un cran, sans boucler", () => {
    expect(listKeyTarget("ArrowDown", 0, 3)).toBe(1);
    expect(listKeyTarget("ArrowDown", 2, 3)).toBe(2);
    expect(listKeyTarget("ArrowUp", 2, 3)).toBe(1);
    expect(listKeyTarget("ArrowUp", 0, 3)).toBe(0);
  });

  it("Début et Fin vont aux extrémités", () => {
    expect(listKeyTarget("Home", 2, 5)).toBe(0);
    expect(listKeyTarget("End", 0, 5)).toBe(4);
  });

  it("les autres touches (Tab, lettres, flèches latérales) ne sont pas prises", () => {
    for (const key of ["Tab", "Enter", "a", "ArrowLeft", "ArrowRight"]) {
      expect(listKeyTarget(key, 1, 3)).toBeNull();
    }
  });

  it("liste vide : rien à viser", () => {
    expect(listKeyTarget("ArrowDown", 0, 0)).toBeNull();
  });
});
