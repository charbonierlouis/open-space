import { describe, expect, it } from "vitest";
import type { PanLimits } from "./camera-bounds";
import { createPanKeeper } from "./pan-keeper";

const controls = (x: number, z: number) => ({
  target: { x, z },
  object: { position: { x: x + 10, z: z + 10 } },
});

describe("createPanKeeper (correction de pan des contrôles)", () => {
  it("ramène cible et caméra du même décalage quand la cible sort de l'emprise", () => {
    const limits: PanLimits = { minX: -5, maxX: 5, minZ: -5, maxZ: 5 };
    const keep = createPanKeeper({ pan: () => limits, suspended: () => false });
    const c = controls(8, -9);
    keep(c);
    expect(c.target).toEqual({ x: 5, z: -5 });
    expect(c.object.position).toEqual({ x: 15, z: 5 });
  });

  it("laisse les contrôles intacts quand la cible est dans l'emprise", () => {
    const keep = createPanKeeper({
      pan: () => ({ minX: -5, maxX: 5, minZ: -5, maxZ: 5 }),
      suspended: () => false,
    });
    const c = controls(1, 2);
    keep(c);
    expect(c.target).toEqual({ x: 1, z: 2 });
    expect(c.object.position).toEqual({ x: 11, z: 12 });
  });

  it("lit les limites à chaque appel : un cadrage remplacé ne laisse pas l'ancienne emprise (bug : caméra bloquée au bord du bureau quitté)", () => {
    let limits: PanLimits = { minX: 0, maxX: 4, minZ: 0, maxZ: 4 }; // bureau ciblé, à un bord
    const keep = createPanKeeper({ pan: () => limits, suspended: () => false });
    limits = { minX: -20, maxX: 20, minZ: -20, maxZ: 20 }; // vue d'ensemble
    const c = controls(0, -10); // centre de la vue d'ensemble, hors de l'ancien bureau
    keep(c);
    expect(c.target).toEqual({ x: 0, z: -10 });
    expect(c.object.position).toEqual({ x: 10, z: 0 });
  });

  it("ne corrige rien tant que la correction est suspendue (mise en place directe, transition)", () => {
    let suspended = true;
    const keep = createPanKeeper({
      pan: () => ({ minX: 0, maxX: 1, minZ: 0, maxZ: 1 }),
      suspended: () => suspended,
    });
    const c = controls(30, 30);
    keep(c);
    expect(c.target).toEqual({ x: 30, z: 30 });
    suspended = false;
    keep(c);
    expect(c.target).toEqual({ x: 1, z: 1 });
  });
});
