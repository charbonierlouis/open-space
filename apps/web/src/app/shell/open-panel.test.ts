import { describe, expect, it } from "vitest";
import { PANEL_IDS, PANEL_VIEWS, panelReducer, type OpenPanel } from "./open-panel";

describe("panelReducer (une seule fenêtre à la fois)", () => {
  it("n'a aucune fenêtre ouverte au départ", () => {
    const initial: OpenPanel = null;
    expect(panelReducer(initial, { type: "close" })).toBeNull();
  });

  it("ouvre une fenêtre", () => {
    expect(panelReducer(null, { type: "open", panel: "shop" })).toBe("shop");
  });

  it("remplace la fenêtre ouverte au lieu d'en empiler une seconde", () => {
    expect(panelReducer("shop", { type: "open", panel: "offices" })).toBe("offices");
  });

  it("ferme la fenêtre ouverte", () => {
    expect(panelReducer("connection", { type: "close" })).toBeNull();
  });

  it("bascule : rouvrir la même fenêtre la ferme, une autre la remplace", () => {
    expect(panelReducer("shop", { type: "toggle", panel: "shop" })).toBeNull();
    expect(panelReducer(null, { type: "toggle", panel: "shop" })).toBe("shop");
    expect(panelReducer("shop", { type: "toggle", panel: "settings" })).toBe("settings");
  });
});

describe("fenêtres de la coque", () => {
  it("connaît boutique, bureaux, connexion et réglages", () => {
    expect([...PANEL_IDS].sort()).toEqual(["connection", "offices", "settings", "shop"]);
  });

  it("donne un titre et un sous-titre à chaque fenêtre", () => {
    for (const id of PANEL_IDS) {
      expect(PANEL_VIEWS[id].title).not.toBe("");
      expect(PANEL_VIEWS[id].subtitle).not.toBe("");
    }
    expect(PANEL_VIEWS.shop.title).toBe("Boutique");
    expect(PANEL_VIEWS.offices.title).toBe("Bureaux");
    expect(PANEL_VIEWS.settings.title).toBe("Réglages");
  });
});
