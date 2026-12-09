import { describe, expect, it } from "vitest";
import { shouldCloseMenu } from "./menu-dismissal";

describe("shouldCloseMenu : quand le menu mobile se referme", () => {
  it("à la touche Échap", () => {
    expect(shouldCloseMenu({ type: "keydown", key: "Escape" })).toBe(true);
  });

  it("au clic sur un lien du menu", () => {
    expect(shouldCloseMenu({ type: "click", targetTag: "A" })).toBe(true);
  });

  it("pas pour une autre touche ni un clic hors d'un lien", () => {
    expect(shouldCloseMenu({ type: "keydown", key: "Tab" })).toBe(false);
    expect(shouldCloseMenu({ type: "click", targetTag: "NAV" })).toBe(false);
  });
});
