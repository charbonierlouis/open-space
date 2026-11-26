import { describe, expect, it } from "vitest";
import {
  PANEL_IDS,
  PANEL_VIEWS,
  SETTINGS_HELP,
  announcementHost,
  closeBlockedReason,
  panelReducer,
  type OpenPanel,
} from "./open-panel";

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
});

describe("fenêtres de la coque", () => {
  it("connaît boutique, bureaux, construction d'une pièce, connexion et réglages", () => {
    expect([...PANEL_IDS].sort()).toEqual(["build", "connection", "offices", "settings", "shop"]);
  });

  it("donne un titre et un sous-titre à chaque fenêtre", () => {
    for (const id of PANEL_IDS) {
      expect(PANEL_VIEWS[id].title).not.toBe("");
      expect(PANEL_VIEWS[id].subtitle).not.toBe("");
    }
    expect(PANEL_VIEWS.shop.title).toBe("Boutique");
    expect(PANEL_VIEWS.offices.title).toBe("Mes bureaux");
    expect(PANEL_VIEWS.build.title).toBe("Construire une pièce");
    expect(PANEL_VIEWS.settings.title).toBe("Réglages");
  });
});

describe("sous-titre des fenêtres de bureaux (#44)", () => {
  it("dit qu'un bureau est une équipe qui travaille sur un projet", () => {
    expect(PANEL_VIEWS.offices.subtitle).toBe(
      "Un bureau = une équipe qui travaille sur un projet de votre ordinateur.",
    );
  });
});

describe("closeBlockedReason (fermeture bloquée pendant un recrutement)", () => {
  it("bloque la Boutique tant qu'un recrutement est en cours", () => {
    expect(closeBlockedReason("shop", { hiring: true })).toBe("Recrutement en cours…");
  });

  it("ne bloque rien sans recrutement en cours", () => {
    expect(closeBlockedReason("shop", { hiring: false })).toBeUndefined();
  });

  it("ne bloque pas les autres fenêtres, même pendant un recrutement", () => {
    expect(closeBlockedReason("offices", { hiring: true })).toBeUndefined();
    expect(closeBlockedReason("connection", { hiring: true })).toBeUndefined();
    expect(closeBlockedReason(null, { hiring: true })).toBeUndefined();
  });
});

describe("announcementHost (où vit la région d'annonce de la connexion)", () => {
  it("l'en-tête quand aucune fenêtre n'est ouverte", () => {
    expect(announcementHost(null)).toBe("header");
  });

  it("la fenêtre ouverte (l'en-tête est inerte), jamais les deux à la fois", () => {
    for (const id of PANEL_IDS) expect(announcementHost(id)).toBe("window");
  });
});

describe("SETTINGS_HELP", () => {
  it("renvoie vers la pastille de connexion de l'en-tête, sans citer un libellé qui change", () => {
    expect(SETTINGS_HELP).toContain("pastille de connexion de l'en-tête");
    expect(SETTINGS_HELP).not.toContain("Ordinateur relié");
  });
});
