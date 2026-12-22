import { describe, expect, it } from "vitest";
import { ROOM_AMBIANCES, type RoomAmbiance } from "../domain/ambiance-furniture";
import { computeOfficeLayout } from "../domain/office-layout";
import { buildWorkstationPrimitives } from "./workstation-primitives";

describe("buildWorkstationPrimitives", () => {
  const layout = computeOfficeLayout({ seats: 6 });
  const parts = buildWorkstationPrimitives(layout.workstations);

  it("produit le même nombre de pièces pour chaque poste", () => {
    expect(parts.length).toBeGreaterThan(0);
    expect(parts.length % layout.workstations.length).toBe(0);
  });

  it("pose chaque pièce reposant sur le sol, avec des dimensions positives", () => {
    for (const part of parts) {
      expect(part.position[1] - part.size[1] / 2).toBeGreaterThanOrEqual(-1e-9);
      expect(part.size.every((s) => s > 0)).toBe(true);
    }
  });

  it("détaille bureau, écran, clavier, souris et chaise", () => {
    const names = new Set(parts.map((p) => p.part));
    for (const name of [
      "desk-top",
      "desk-drawer",
      "monitor-frame",
      "monitor-screen",
      "keyboard",
      "mouse",
      "mug",
      "chair-seat",
      "chair-back",
      "chair-arm",
      "chair-wheel",
    ]) {
      expect(names, name).toContain(name);
    }
  });

  it("l'écran est émissif (il s'allume), le reste du poste non", () => {
    for (const part of parts) {
      expect(part.emissive).toBe(part.part === "monitor-screen");
    }
  });

  it("applique la rotation du poste aux décalages locaux", () => {
    const base = { id: "w", position: { x: 2, z: 3 }, rotationY: 0 };
    const [front] = buildWorkstationPrimitives([base]);
    const [turned] = buildWorkstationPrimitives([{ ...base, rotationY: Math.PI }]);
    expect(turned!.position[0] - 2).toBeCloseTo(-(front!.position[0] - 2));
    expect(turned!.position[2] - 3).toBeCloseTo(-(front!.position[2] - 3));
    expect(turned!.rotationY).toBeCloseTo(Math.PI);
  });

  it("chaises assorties dans une pièce, et propres à chaque ambiance (maquette)", () => {
    const seatColor = (ambiance: RoomAmbiance) => {
      const chairs = buildWorkstationPrimitives(layout.workstations, ambiance).filter(
        (p) => p.part === "chair-seat",
      );
      expect(chairs).toHaveLength(6);
      expect(new Set(chairs.map((c) => c.color)).size).toBe(1);
      return chairs[0]!.color;
    };
    expect(new Set(ROOM_AMBIANCES.map(seatColor)).size).toBe(4);
  });

  it("détaille le poste de la maquette : feuille, café, écran décalé sur la gauche", () => {
    const names = new Set(parts.map((p) => p.part));
    for (const name of ["paper", "paper-line", "mug-coffee", "keyboard-keys"]) {
      expect(names, name).toContain(name);
    }
    const station = { id: "w", position: { x: 0, z: 0 }, rotationY: 0 };
    const screen = buildWorkstationPrimitives([station]).find((p) => p.part === "monitor-screen")!;
    expect(screen.position[0]).toBeLessThan(-0.3);
  });

  it("ne contient plus de marqueur d'agent : les personnages ont leurs propres pièces", () => {
    const station = { id: "w", position: { x: 2, z: 3 }, rotationY: 0 };
    const occupied = buildWorkstationPrimitives([{ ...station, occupant: { color: "#123456" } }]);
    expect(occupied).toEqual(buildWorkstationPrimitives([station]));
  });
});
