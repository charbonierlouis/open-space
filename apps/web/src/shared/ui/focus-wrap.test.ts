import { describe, expect, it } from "vitest";
import { isTabStop, wrapFocusIndex } from "./focus-wrap";

describe("wrapFocusIndex (focus piégé dans la fenêtre)", () => {
  it("laisse le navigateur avancer au milieu de la liste", () => {
    expect(
      wrapFocusIndex({ count: 4, backwards: false, position: { kind: "item", index: 1 } }),
    ).toBeNull();
    expect(
      wrapFocusIndex({ count: 4, backwards: true, position: { kind: "item", index: 2 } }),
    ).toBeNull();
  });

  it("revient au premier élément depuis le dernier (Tab)", () => {
    expect(
      wrapFocusIndex({ count: 4, backwards: false, position: { kind: "item", index: 3 } }),
    ).toBe(0);
  });

  it("va au dernier élément depuis le premier (Maj+Tab)", () => {
    expect(
      wrapFocusIndex({ count: 4, backwards: true, position: { kind: "item", index: 0 } }),
    ).toBe(3);
  });

  it("ramène le focus dans la fenêtre s'il est ailleurs dans la page", () => {
    expect(wrapFocusIndex({ count: 4, backwards: false, position: { kind: "outside" } })).toBe(0);
    expect(wrapFocusIndex({ count: 4, backwards: true, position: { kind: "outside" } })).toBe(3);
  });

  it("laisse le navigateur avancer depuis un élément de la fenêtre hors liste (message, texte)", () => {
    // Message tabIndex=-1 au milieu : 2 éléments focalisables le précèdent, 2 le suivent.
    const position = { kind: "between", before: 2 } as const;
    expect(wrapFocusIndex({ count: 4, backwards: false, position })).toBeNull();
    expect(wrapFocusIndex({ count: 4, backwards: true, position })).toBeNull();
  });

  it("boucle depuis un élément hors liste quand plus rien ne suit (Tab) ou ne précède (Maj+Tab)", () => {
    expect(
      wrapFocusIndex({ count: 4, backwards: false, position: { kind: "between", before: 4 } }),
    ).toBe(0);
    expect(
      wrapFocusIndex({ count: 4, backwards: true, position: { kind: "between", before: 0 } }),
    ).toBe(3);
  });

  it("ne propose rien sans élément focalisable", () => {
    expect(
      wrapFocusIndex({ count: 0, backwards: false, position: { kind: "outside" } }),
    ).toBeNull();
  });
});

describe("isTabStop (éléments comptés par le piège à focus)", () => {
  const base = { disabled: false, tabindex: null, visible: true, active: false };

  it("compte un contrôle visible et actif", () => {
    expect(isTabStop(base)).toBe(true);
  });

  it("ignore un contrôle désactivé, y compris par un <fieldset disabled>", () => {
    expect(isTabStop({ ...base, disabled: true })).toBe(false);
  });

  it("ignore un contrôle natif en tabindex=-1", () => {
    expect(isTabStop({ ...base, tabindex: "-1" })).toBe(false);
  });

  it("compte un élément en tabindex positif ou nul", () => {
    expect(isTabStop({ ...base, tabindex: "0" })).toBe(true);
  });

  it("ignore un élément invisible, sauf s'il porte le focus", () => {
    expect(isTabStop({ ...base, visible: false })).toBe(false);
    expect(isTabStop({ ...base, visible: false, active: true })).toBe(true);
  });
});
