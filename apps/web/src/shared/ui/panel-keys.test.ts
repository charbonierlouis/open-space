import { describe, expect, it } from "vitest";
import { panelKeyDecision } from "./panel-keys";

describe("panelKeyDecision : clavier d'un panneau flottant", () => {
  it("Échap ferme le panneau, que le focus soit dedans ou dehors", () => {
    expect(panelKeyDecision({ key: "Escape", role: "menu" })).toBe("close");
    expect(panelKeyDecision({ key: "Escape", role: "dialog" })).toBe("close");
  });

  it("Tab ferme un menu (pattern ARIA menu : le focus continue sa route)", () => {
    expect(panelKeyDecision({ key: "Tab", role: "menu" })).toBe("close");
  });

  it("Tab ne ferme pas un panneau de choix (dialogue) : on y circule entre les agents", () => {
    expect(panelKeyDecision({ key: "Tab", role: "dialog" })).toBe("ignore");
  });

  it("les autres touches sont laissées au panneau", () => {
    expect(panelKeyDecision({ key: "ArrowDown", role: "menu" })).toBe("ignore");
    expect(panelKeyDecision({ key: "Enter", role: "dialog" })).toBe("ignore");
  });
});
