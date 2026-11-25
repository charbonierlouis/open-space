import { describe, expect, it } from "vitest";
import { wrapFocusIndex } from "./focus-wrap";

describe("wrapFocusIndex (focus piégé dans la fenêtre)", () => {
  it("laisse le navigateur avancer au milieu de la liste", () => {
    expect(wrapFocusIndex({ count: 4, current: 1, backwards: false })).toBeNull();
    expect(wrapFocusIndex({ count: 4, current: 2, backwards: true })).toBeNull();
  });

  it("revient au premier élément depuis le dernier (Tab)", () => {
    expect(wrapFocusIndex({ count: 4, current: 3, backwards: false })).toBe(0);
  });

  it("va au dernier élément depuis le premier (Maj+Tab)", () => {
    expect(wrapFocusIndex({ count: 4, current: 0, backwards: true })).toBe(3);
  });

  it("ramène le focus dans la fenêtre s'il est ailleurs", () => {
    expect(wrapFocusIndex({ count: 4, current: -1, backwards: false })).toBe(0);
    expect(wrapFocusIndex({ count: 4, current: -1, backwards: true })).toBe(3);
  });

  it("ne propose rien sans élément focalisable", () => {
    expect(wrapFocusIndex({ count: 0, current: -1, backwards: false })).toBeNull();
  });
});
