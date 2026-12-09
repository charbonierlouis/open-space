import { describe, expect, it } from "vitest";
import { CLICK_MAX_DELTA_PX, hasPriorityTarget, isClickWithoutDrag } from "./click";

describe("isClickWithoutDrag", () => {
  it("accepte un clic immobile ou un tremblement sous le seuil", () => {
    expect(isClickWithoutDrag(0)).toBe(true);
    expect(isClickWithoutDrag(CLICK_MAX_DELTA_PX)).toBe(true);
  });

  it("refuse un glissement (R3F appelle onClick même après un déplacement)", () => {
    expect(isClickWithoutDrag(CLICK_MAX_DELTA_PX + 0.1)).toBe(false);
    expect(isClickWithoutDrag(120)).toBe(false);
  });

  it("a un seuil de 2 pixels", () => {
    expect(CLICK_MAX_DELTA_PX).toBe(2);
  });
});

describe("hasPriorityTarget", () => {
  const node = (userData: Record<string, unknown>, parent: unknown = null) => ({
    userData,
    parent,
  });

  it("vrai si un objet sous le pointeur, ou l'un de ses parents, est prioritaire", () => {
    const marker = node({ clickPriority: true });
    expect(hasPriorityTarget([{ object: node({}) }, { object: node({}, marker) }])).toBe(true);
    expect(hasPriorityTarget([{ object: marker }])).toBe(true);
  });

  it("faux sinon : la pièce garde son clic", () => {
    expect(hasPriorityTarget([{ object: node({}, node({})) }])).toBe(false);
    expect(hasPriorityTarget([])).toBe(false);
  });
});
