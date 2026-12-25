import { describe, expect, it } from "vitest";
import {
  AMBIANCE_STYLES,
  FURNITURE_CATALOG,
  ROOM_AMBIANCES,
} from "@/features/office-scene/domain/ambiance-furniture";
import { AMBIANCES } from "@/features/organisation/domain/ambiance";
import { AMBIANCE_OPTIONS } from "@/features/organisation/ui/office-options-view";

/**
 * Les contextes ne s'importent pas : la liste des thèmes est déclarée trois fois (domaine, scène,
 * sélecteur). Ce test de composition fait échouer la CI au premier oubli (voir
 * `docs/architecture.md`, « Ajouter un thème de bureau »).
 */
describe("listes des thèmes de bureau", () => {
  const domain = [...AMBIANCES].sort();

  it("la scène connaît exactement les thèmes du domaine", () => {
    expect([...ROOM_AMBIANCES].sort()).toEqual(domain);
  });

  it("le sélecteur propose chaque thème du domaine, une seule fois", () => {
    expect(AMBIANCE_OPTIONS.map((option) => option.id).sort()).toEqual(domain);
  });

  it("chaque thème a son habillage et son mobilier, sans entrée orpheline", () => {
    expect(Object.keys(AMBIANCE_STYLES).sort()).toEqual(domain);
    expect(Object.keys(FURNITURE_CATALOG).sort()).toEqual(domain);
  });

  it("aucun thème ne porte le libellé d'un autre", () => {
    const labels = AMBIANCE_OPTIONS.map((option) => option.label);
    expect(new Set(labels).size).toBe(labels.length);
  });
});
