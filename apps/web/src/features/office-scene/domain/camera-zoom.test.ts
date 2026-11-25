import { describe, expect, it } from "vitest";
import { stepZoom, zoomBase, ZOOM_STEP_FACTOR } from "./camera-zoom";

const range = { min: 20, max: 160 };

describe("stepZoom (boutons zoom + / −)", () => {
  it("zoome d'un pas multiplicatif", () => {
    expect(stepZoom(50, "in", range)).toBeCloseTo(50 * ZOOM_STEP_FACTOR);
  });

  it("dézoome d'un pas multiplicatif", () => {
    expect(stepZoom(50, "out", range)).toBeCloseTo(50 / ZOOM_STEP_FACTOR);
  });

  it("zoomer puis dézoomer revient au zoom de départ", () => {
    expect(stepZoom(stepZoom(50, "in", range), "out", range)).toBeCloseTo(50);
  });

  it("ne dépasse pas le zoom maximal du cadrage courant", () => {
    expect(stepZoom(150, "in", range)).toBe(160);
    expect(stepZoom(160, "in", range)).toBe(160);
  });

  it("ne descend pas sous le zoom minimal du cadrage courant", () => {
    expect(stepZoom(21, "out", range)).toBe(20);
    expect(stepZoom(20, "out", range)).toBe(20);
  });

  it("ramène dans la plage un zoom qui en est sorti (cadrage plus étroit)", () => {
    expect(stepZoom(300, "out", range)).toBe(160);
    expect(stepZoom(5, "in", range)).toBe(20);
  });

  it("respecte un minimum abaissé pour une fenêtre étroite", () => {
    expect(stepZoom(12, "out", { min: 10, max: 160 })).toBe(10);
  });
});

describe("zoomBase (zoom de départ d'une commande de zoom)", () => {
  it("part du zoom courant hors transition", () => {
    expect(zoomBase({ animating: false, current: 50, goal: 120 })).toBe(50);
  });

  it("part du zoom d'arrivée pendant une transition de cadrage (elle est terminée d'abord)", () => {
    expect(zoomBase({ animating: true, current: 50, goal: 120 })).toBe(120);
  });
});
