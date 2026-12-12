import { describe, expect, it } from "vitest";
import {
  PANEL_IDS,
  permissionsBlocked,
  PANEL_VIEWS,
  SETTINGS_HELP,
  acceptsBuiltRoom,
  announcementHost,
  closeBlockedReason,
  guardPanelAction,
  isDrawer,
  panelReducer,
  TEAM_DRAWER_ID,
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
    expect([...PANEL_IDS].sort()).toEqual([
      "build",
      "connection",
      "day",
      "deliverables",
      "offices",
      "routines",
      "settings",
      "shop",
      "tasks",
      "tools",
      "workflows",
    ]);
  });

  it("donne un titre et un sous-titre à chaque fenêtre", () => {
    for (const id of PANEL_IDS) {
      expect(PANEL_VIEWS[id].title).not.toBe("");
      expect(PANEL_VIEWS[id].subtitle).not.toBe("");
    }
    expect(PANEL_VIEWS.shop.title).toBe("Boutique d'agents");
    expect(PANEL_VIEWS.offices.title).toBe("Mes bureaux");
    expect(PANEL_VIEWS.build.title).toBe("Construire une pièce");
    expect(PANEL_VIEWS.settings.title).toBe("Réglages");
    expect(PANEL_VIEWS.day.title).toBe("Ma journée");
    expect(PANEL_VIEWS.workflows).toEqual({
      title: "Workflows",
      subtitle: "Des enchaînements d'étapes confiées à vos agents, avec des contrôles.",
      wide: true,
    });
    expect(PANEL_VIEWS.tools).toEqual({
      title: "Outils de l'entreprise",
      subtitle:
        "Connecteurs, plugins et navigateur que vos bureaux et vos agents peuvent utiliser.",
      wide: true,
    });
    expect(PANEL_VIEWS.deliverables).toEqual({
      title: "Livrables",
      subtitle: "Les fichiers produits par vos agents : pages, documents, schémas, tableaux…",
      wide: true,
    });
    expect(PANEL_VIEWS.routines).toEqual({
      title: "Routines",
      subtitle: "Des tâches qui se lancent toutes seules, une fois ou régulièrement.",
      wide: true,
    });
    expect(PANEL_VIEWS.tasks).toEqual({
      title: "Tâches",
      subtitle: "Notez vos idées, confiez-les à vos agents, validez leur travail.",
      wide: true,
    });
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
    expect(closeBlockedReason("shop", { hiring: true, building: false })).toBe(
      "Recrutement en cours…",
    );
  });

  it("ne bloque rien sans recrutement en cours", () => {
    expect(closeBlockedReason("shop", { hiring: false, building: false })).toBeUndefined();
  });

  it("ne bloque pas les autres fenêtres, même pendant un recrutement", () => {
    expect(closeBlockedReason("offices", { hiring: true, building: false })).toBeUndefined();
    expect(closeBlockedReason("connection", { hiring: true, building: false })).toBeUndefined();
    expect(closeBlockedReason(null, { hiring: true, building: false })).toBeUndefined();
  });
});

describe("fermeture bloquée pendant la construction d'une pièce (#44)", () => {
  it("bloque « Construire une pièce » tant que la pièce se construit", () => {
    expect(closeBlockedReason("build", { hiring: false, building: true })).toBe(
      "Construction en cours…",
    );
  });

  it("ne bloque pas « Construire une pièce » sans construction en cours", () => {
    expect(closeBlockedReason("build", { hiring: false, building: false })).toBeUndefined();
  });

  it("ne bloque pas les autres fenêtres pendant une construction", () => {
    expect(closeBlockedReason("shop", { hiring: false, building: true })).toBeUndefined();
    expect(closeBlockedReason("offices", { hiring: false, building: true })).toBeUndefined();
  });

  it("bloque « Mes bureaux » pendant l'enregistrement d'une action (renommer, ambiance, fermer)", () => {
    const activity = { hiring: false, building: false, officeAction: true };
    expect(closeBlockedReason("offices", activity)).toBe("Enregistrement en cours…");
    expect(closeBlockedReason("shop", activity)).toBeUndefined();
    expect(closeBlockedReason("build", activity)).toBeUndefined();
  });

  it("laisse « Mes bureaux » se fermer sans action en cours", () => {
    expect(
      closeBlockedReason("offices", { hiring: false, building: false, officeAction: false }),
    ).toBeUndefined();
  });

  it("garde « Recrutement en cours… » pour la Boutique", () => {
    expect(closeBlockedReason("shop", { hiring: true, building: true })).toBe(
      "Recrutement en cours…",
    );
  });
});

describe("acceptsBuiltRoom (défense : une pièce construite après la fermeture est ignorée)", () => {
  it("accepte le résultat tant que « Construire une pièce » est la fenêtre ouverte", () => {
    expect(acceptsBuiltRoom("build")).toBe(true);
  });

  it("l'ignore quand la fenêtre a été fermée ou remplacée", () => {
    expect(acceptsBuiltRoom(null)).toBe(false);
    expect(acceptsBuiltRoom("offices")).toBe(false);
    expect(acceptsBuiltRoom("shop")).toBe(false);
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
  it("annonce la section « Réglages avancés » et ne renvoie plus à l'ancienne fenêtre technique", () => {
    expect(SETTINGS_HELP).toContain("Réglages avancés");
    expect(SETTINGS_HELP).not.toContain("pastille de connexion");
    expect(SETTINGS_HELP).not.toContain("Ordinateur relié");
  });
});

describe("fenêtre « Reliez votre ordinateur » (#46)", () => {
  it("titre et sous-titre du guide, en fenêtre large, sans mot technique", () => {
    expect(PANEL_VIEWS.connection).toEqual({
      title: "Reliez votre ordinateur",
      subtitle: "Téléchargez l'application : elle relie votre ordinateur toute seule.",
      wide: true,
    });
  });
});

describe("fenêtre Boutique d'agents (#45)", () => {
  it("garde le sous-titre de la maquette et une fenêtre large (grille de cartes)", () => {
    expect(PANEL_VIEWS.shop.subtitle).toBe(
      "Embauchez des coéquipiers prêts à travailler sur vos projets.",
    );
    expect(PANEL_VIEWS.shop.wide).toBe(true);
  });
});

describe("vocabulaire de la fenêtre de connexion et des réglages (#46)", () => {
  it("aucun mot technique dans le titre, le sous-titre et l'aide des réglages", () => {
    const technical = /\b(token|bridge|port|appairage|protocole)\b/i;
    expect(PANEL_VIEWS.connection.title).not.toMatch(technical);
    expect(PANEL_VIEWS.connection.subtitle).not.toMatch(technical);
    expect(SETTINGS_HELP).not.toMatch(technical);
  });
});

describe("tiroir « Mon équipe » (#52)", () => {
  it("est un tiroir, pas une fenêtre : les autres panneaux n'en sont pas", () => {
    expect(isDrawer("team")).toBe(true);
    for (const id of PANEL_IDS) expect(isDrawer(id)).toBe(false);
    expect(isDrawer(null)).toBe(false);
  });

  it("une seule fenêtre ou un seul tiroir à la fois, dans les deux sens", () => {
    expect(panelReducer(null, { type: "open", panel: "team" })).toBe("team");
    expect(panelReducer("team", { type: "open", panel: "shop" })).toBe("shop");
    expect(panelReducer("offices", { type: "open", panel: "team" })).toBe("team");
    expect(panelReducer("team", { type: "close" })).toBeNull();
  });

  it("le tiroir héberge sa propre région d'annonces (mobile : il est modal et l'en-tête inerte)", () => {
    expect(announcementHost("team")).toBe("window");
  });

  it("n'a jamais sa fermeture bloquée (aucune fenêtre modale à protéger)", () => {
    expect(closeBlockedReason("team", { hiring: true, building: true, officeAction: true })).toBe(
      undefined,
    );
  });

  it("a un identifiant stable pour aria-controls", () => {
    expect(TEAM_DRAWER_ID).toBe("team-drawer");
  });
});

describe("panelReducer : bascule du tiroir (boutons à aria-expanded)", () => {
  it("ouvre le tiroir s'il est fermé", () => {
    expect(panelReducer(null, { type: "toggle", panel: "team" })).toBe("team");
  });

  it("le ferme s'il est déjà ouvert", () => {
    expect(panelReducer("team", { type: "toggle", panel: "team" })).toBeNull();
  });

  it("remplace une autre fenêtre ouverte", () => {
    expect(panelReducer("shop", { type: "toggle", panel: "team" })).toBe("team");
  });
});

describe("constat 1 : guardPanelAction protège la saisie de la fiche", () => {
  it("sans modification en attente : l'action s'applique", () => {
    expect(guardPanelAction("team", { type: "close" }, false)).toBe("apply");
    expect(guardPanelAction("team", { type: "toggle", panel: "team" }, false)).toBe("apply");
  });

  it("fermer le tiroir avec des modifications : avertir", () => {
    expect(guardPanelAction("team", { type: "close" }, true)).toBe("warn");
  });

  it("un second clic sur Équipe : avertir", () => {
    expect(guardPanelAction("team", { type: "toggle", panel: "team" }, true)).toBe("warn");
  });

  it("ouvrir Boutique ou Bureaux à la place du tiroir : avertir", () => {
    expect(guardPanelAction("team", { type: "open", panel: "shop" }, true)).toBe("warn");
    expect(guardPanelAction("team", { type: "open", panel: "offices" }, true)).toBe("warn");
    expect(guardPanelAction("team", { type: "open", panel: "build" }, true)).toBe("warn");
  });

  it("rouvrir le tiroir déjà ouvert ne change rien : pas d'avertissement", () => {
    expect(guardPanelAction("team", { type: "open", panel: "team" }, true)).toBe("apply");
  });

  it("tiroir fermé ou autre fenêtre : jamais d'avertissement", () => {
    expect(guardPanelAction(null, { type: "open", panel: "shop" }, true)).toBe("apply");
    expect(guardPanelAction("shop", { type: "close" }, true)).toBe("apply");
  });
});

describe("permissionsBlocked", () => {
  it("rien d'ouvert : rien n'est bloqué", () => {
    expect(permissionsBlocked(null, "side")).toBe(false);
    expect(permissionsBlocked(null, "sheet")).toBe(false);
  });
  it("une fenêtre modale bloque", () => {
    expect(permissionsBlocked("shop", "side")).toBe(true);
  });
  it("le tiroir latéral laisse la page utilisable, la feuille modale bloque", () => {
    expect(permissionsBlocked("team", "side")).toBe(false);
    expect(permissionsBlocked("team", "sheet")).toBe(true);
  });
});
