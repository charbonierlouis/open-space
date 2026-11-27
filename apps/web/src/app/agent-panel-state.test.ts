import { describe, expect, it } from "vitest";
import { INITIAL_PANEL_TAB, panelFocusTarget, tabAfterCloseAttempt } from "./agent-panel-state";

describe("état du panneau d'un agent", () => {
  it("s'ouvre sur « En direct »", () => {
    expect(INITIAL_PANEL_TAB).toBe("live");
  });

  it("une fermeture retenue bascule sur « Fiche », où l'avertissement est affiché", () => {
    expect(tabAfterCloseAttempt("live", 0, 1)).toBe("sheet");
    expect(tabAfterCloseAttempt("live", 2, 3)).toBe("sheet");
  });

  it("sans nouvelle tentative, l'onglet ne change pas", () => {
    expect(tabAfterCloseAttempt("live", 1, 1)).toBe("live");
    expect(tabAfterCloseAttempt("sheet", 1, 1)).toBe("sheet");
  });

  it("le focus initial est le bouton retour, visible quel que soit l'onglet", () => {
    expect(panelFocusTarget("live")).toBe("back");
    expect(panelFocusTarget("sheet")).toBe("back");
  });
});
