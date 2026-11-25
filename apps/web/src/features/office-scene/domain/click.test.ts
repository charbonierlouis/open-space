import { describe, expect, it } from "vitest";
import { CLICK_MAX_DELTA_PX, isClickWithoutDrag } from "./click";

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
