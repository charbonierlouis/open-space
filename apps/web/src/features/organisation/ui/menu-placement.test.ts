import { describe, expect, it } from "vitest";
import { menuPlacement } from "./menu-placement";

describe("menuPlacement : de quel côté du bouton s'ouvre le menu « … »", () => {
  it("s'ouvre vers le bas quand la place y suffit (première rangée de cartes)", () => {
    expect(menuPlacement({ spaceAbove: 20, spaceBelow: 300, menuHeight: 200 })).toBe("below");
  });

  it("s'ouvre vers le haut quand le bas manque et que le haut a plus de place", () => {
    expect(menuPlacement({ spaceAbove: 400, spaceBelow: 60, menuHeight: 200 })).toBe("above");
  });

  it("reste en bas quand aucun côté ne suffit mais que le bas est le plus grand", () => {
    expect(menuPlacement({ spaceAbove: 50, spaceBelow: 100, menuHeight: 200 })).toBe("below");
  });

  it("accepte une place égale à la hauteur du menu", () => {
    expect(menuPlacement({ spaceAbove: 500, spaceBelow: 200, menuHeight: 200 })).toBe("below");
  });
});
