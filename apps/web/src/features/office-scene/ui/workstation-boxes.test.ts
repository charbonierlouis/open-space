import { describe, expect, it } from "vitest";
import { computeOfficeLayout } from "../domain/office-layout";
import { buildWorkstationBoxes } from "./workstation-boxes";

describe("buildWorkstationBoxes", () => {
  const layout = computeOfficeLayout({ seats: 6 });
  const boxes = buildWorkstationBoxes(layout.workstations);

  it("produit le même nombre de pièces pour chaque poste", () => {
    expect(boxes.length).toBeGreaterThan(0);
    expect(boxes.length % layout.workstations.length).toBe(0);
  });

  it("pose chaque pièce autour de la position de son poste, reposant sur le sol", () => {
    for (const box of boxes) {
      expect(box.position[1] - box.size[1] / 2).toBeGreaterThanOrEqual(-1e-9);
      expect(box.size.every((s) => s > 0)).toBe(true);
    }
  });

  it("applique la rotation du poste aux décalages locaux", () => {
    const base = { id: "w", position: { x: 2, z: 3 }, rotationY: 0 };
    const [front] = buildWorkstationBoxes([base]);
    const [turned] = buildWorkstationBoxes([{ ...base, rotationY: Math.PI }]);
    // Un demi-tour inverse les décalages x et z autour du centre du poste.
    expect(turned!.position[0] - 2).toBeCloseTo(-(front!.position[0] - 2));
    expect(turned!.position[2] - 3).toBeCloseTo(-(front!.position[2] - 3));
    expect(turned!.rotationY).toBeCloseTo(Math.PI);
  });

  it("varie la couleur des chaises d'un poste à l'autre", () => {
    const chairs = boxes.filter((b) => b.part === "chair-seat");
    expect(chairs).toHaveLength(6);
    expect(new Set(chairs.map((c) => c.color)).size).toBeGreaterThan(1);
  });
});
