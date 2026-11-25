import { describe, expect, it } from "vitest";
import {
  ISOMETRIC_AZIMUTH,
  ISOMETRIC_POLAR,
  clampToRange,
  computeCameraBounds,
  fitZoom,
  minZoomFor,
  orbitPosition,
  panCorrection,
} from "./camera-bounds";

const room = { width: 12, depth: 10, wallHeight: 3 };

describe("computeCameraBounds", () => {
  const bounds = computeCameraBounds(room);

  it("borne le pan à l'emprise de la pièce", () => {
    expect(bounds.pan).toEqual({ minX: -6, maxX: 6, minZ: -5, maxZ: 5 });
  });

  it("limite la rotation azimutale à ±45° autour de la vue isométrique", () => {
    expect(bounds.azimuth.default).toBeCloseTo(Math.PI / 4);
    expect(bounds.azimuth.min).toBeCloseTo(0);
    expect(bounds.azimuth.max).toBeCloseTo(Math.PI / 2);
  });

  it("fixe l'angle polaire sur l'élévation isométrique (≈ 35,26°)", () => {
    expect(bounds.polar.min).toBe(bounds.polar.max);
    expect(bounds.polar.min).toBeCloseTo(Math.acos(1 / Math.sqrt(3)));
  });

  it("encadre le zoom : min < défaut < max", () => {
    expect(bounds.zoom.min).toBeGreaterThan(0);
    expect(bounds.zoom.default).toBeGreaterThan(bounds.zoom.min);
    expect(bounds.zoom.max).toBeGreaterThan(bounds.zoom.default);
  });
});

describe("clampToRange", () => {
  it("ramène une valeur dans [min, max]", () => {
    expect(clampToRange(5, 0, 3)).toBe(3);
    expect(clampToRange(-5, 0, 3)).toBe(0);
    expect(clampToRange(2, 0, 3)).toBe(2);
  });
});

describe("fitZoom", () => {
  const zoom = computeCameraBounds(room).zoom;

  it("cadre la pièce entière dans la fenêtre", () => {
    const z = fitZoom(room, { width: 1200, height: 800 }, zoom);
    expect(z).toBeGreaterThanOrEqual(zoom.min);
    expect(z).toBeLessThanOrEqual(zoom.max);
    // Étendue horizontale projetée de la pièce : (largeur + profondeur) · cos 45°.
    expect(((room.width + room.depth) * Math.SQRT1_2 * z) / 1200).toBeLessThanOrEqual(1);
  });

  it("zoome moins sur une petite fenêtre que sur une grande", () => {
    const small = fitZoom(room, { width: 400, height: 300 }, zoom);
    const big = fitZoom(room, { width: 1600, height: 1000 }, zoom);
    expect(small).toBeLessThan(big);
  });

  it("reste dans les bornes de zoom, même pour une fenêtre dégénérée", () => {
    expect(fitZoom(room, { width: 0, height: 0 }, zoom)).toBe(zoom.min);
    expect(fitZoom(room, { width: 100000, height: 100000 }, zoom)).toBe(zoom.max);
  });
});

describe("orbitPosition", () => {
  it("place la caméra sur la sphère de visée : azimut 45° et élévation isométrique donnent x = z", () => {
    const [x, y, z] = orbitPosition(ISOMETRIC_AZIMUTH, ISOMETRIC_POLAR, 30);
    expect(x).toBeCloseTo(z);
    expect(y).toBeGreaterThan(0);
    expect(Math.hypot(x, y, z)).toBeCloseTo(30);
  });

  it("azimut 0 : la caméra est sur l'axe +Z", () => {
    const [x, , z] = orbitPosition(0, Math.PI / 2, 10);
    expect(x).toBeCloseTo(0);
    expect(z).toBeCloseTo(10);
  });
});

describe("panCorrection", () => {
  const limits = computeCameraBounds(room).pan;

  it("ne corrige rien à l'intérieur de l'emprise (bords compris)", () => {
    expect(panCorrection({ x: 1, z: -2 }, limits)).toEqual({ dx: 0, dz: 0 });
    expect(panCorrection({ x: 6, z: -5 }, limits)).toEqual({ dx: 0, dz: 0 });
  });

  it("ramène sur X seul quand seule la cible déborde en X", () => {
    expect(panCorrection({ x: 8, z: 1 }, limits)).toEqual({ dx: -2, dz: 0 });
    expect(panCorrection({ x: -9, z: 1 }, limits)).toEqual({ dx: 3, dz: 0 });
  });

  it("ramène sur Z seul quand seule la cible déborde en Z", () => {
    expect(panCorrection({ x: 0, z: 7 }, limits)).toEqual({ dx: 0, dz: -2 });
    expect(panCorrection({ x: 0, z: -6 }, limits)).toEqual({ dx: 0, dz: 1 });
  });

  it("ramène sur les deux axes quand la cible déborde en X et en Z", () => {
    expect(panCorrection({ x: 10, z: -8 }, limits)).toEqual({ dx: -4, dz: 3 });
  });
});

describe("cadrage vertical et zoom minimal dérivé de la fenêtre", () => {
  const sixSeats = { width: 14, depth: 11.6, wallHeight: 3 };
  const range = computeCameraBounds(sixSeats).zoom;
  const cosP = Math.cos(ISOMETRIC_POLAR);
  const sinP = Math.sin(ISOMETRIC_POLAR);
  const diagonal = (sixSeats.width + sixSeats.depth) * Math.SQRT1_2;
  // Ordonnée écran (vers le haut) depuis la cible au centre du sol : haut des murs du fond, bas du sol.
  const top = (diagonal / 2) * cosP + sixSeats.wallHeight * sinP;
  const bottom = (diagonal / 2) * cosP;
  const viewports = [
    { width: 1200, height: 800 },
    { width: 1920, height: 900 },
    { width: 1000, height: 1000 },
    { width: 800, height: 1200 },
    { width: 390, height: 844 },
    { width: 320, height: 640 },
  ];

  it.each(viewports)("garde murs et sol entièrement dans la fenêtre %o", (viewport) => {
    const z = fitZoom(sixSeats, viewport, range);
    expect(top * z).toBeLessThanOrEqual(viewport.height / 2);
    expect(bottom * z).toBeLessThanOrEqual(viewport.height / 2);
    expect((diagonal / 2) * z).toBeLessThanOrEqual(viewport.width / 2);
  });

  it("abaisse le zoom minimal sous ZOOM.min quand la pièce ne tient pas à ce zoom (320 px)", () => {
    const viewport = { width: 320, height: 640 };
    const min = minZoomFor(sixSeats, viewport, range);
    expect(min).toBeLessThan(range.min);
    expect(min).toBeGreaterThan(0);
    expect(fitZoom(sixSeats, viewport, range)).toBeLessThan(range.min);
    // Le dézoom permet de voir toute la pièce : sol (largeur) dans la fenêtre au zoom minimal.
    expect((diagonal / 2) * min).toBeLessThanOrEqual(viewport.width / 2);
  });

  it("conserve ZOOM.min quand la fenêtre est assez grande", () => {
    expect(minZoomFor(sixSeats, { width: 1200, height: 800 }, range)).toBe(range.min);
  });

  it("garde le zoom minimal de la plage pour une fenêtre dégénérée", () => {
    expect(minZoomFor(sixSeats, { width: 0, height: 0 }, range)).toBe(range.min);
  });
});
