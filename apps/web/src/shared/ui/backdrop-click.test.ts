import { describe, expect, it } from "vitest";
import { BACKDROP_GRACE_MS, shouldCloseOnBackdrop } from "./backdrop-click";

const base = {
  pressedOnBackdrop: true,
  pressedAt: 1_000,
  clickedOnBackdrop: true,
  openedAt: 0,
};

describe("shouldCloseOnBackdrop (clic sur le fond d'une fenêtre)", () => {
  it("ferme quand l'appui et le clic ont lieu sur le fond", () => {
    expect(shouldCloseOnBackdrop(base)).toBe(true);
  });

  it("ne ferme pas quand le glissement part du contenu (champ, texte) et finit sur le fond", () => {
    expect(shouldCloseOnBackdrop({ ...base, pressedOnBackdrop: false })).toBe(false);
  });

  it("ne ferme pas quand l'appui est sur le fond mais le clic ailleurs", () => {
    expect(shouldCloseOnBackdrop({ ...base, clickedOnBackdrop: false })).toBe(false);
  });

  it("ne ferme pas sans appui connu (fenêtre apparue entre l'appui et le clic)", () => {
    expect(shouldCloseOnBackdrop({ ...base, pressedAt: null })).toBe(false);
  });

  it("ignore un appui qui suit l'ouverture de moins de 300 ms (double clic sur le bouton)", () => {
    expect(BACKDROP_GRACE_MS).toBe(300);
    expect(shouldCloseOnBackdrop({ ...base, openedAt: 900, pressedAt: 1_000 })).toBe(false);
    expect(shouldCloseOnBackdrop({ ...base, openedAt: 700, pressedAt: 1_000 })).toBe(true);
  });
});
