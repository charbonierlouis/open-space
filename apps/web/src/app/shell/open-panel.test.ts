import { describe, expect, it } from "vitest";
import {
  PANEL_IDS,
  PANEL_VIEWS,
  connectionSubtitle,
  announcesConnection,
  SETTINGS_HELP,
  acceptsBuiltRoom,
  announcementHost,
  closeBlockedReason,
  guardPanelAction,
  holdsPendingDraft,
  panelReducer,
  permissionsPlacement,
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
      "team",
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
      subtitle: "Téléchargez l'application, puis saisissez le code qu'elle affiche.",
      wide: true,
    });
  });
});

describe("sous-titre de la liaison selon l'appareil (#252)", () => {
  it("garde le sous-titre ordinateur, y compris pendant la détection", () => {
    expect(connectionSubtitle("computer")).toBe(PANEL_VIEWS.connection.subtitle);
    expect(connectionSubtitle("detecting")).toBe(PANEL_VIEWS.connection.subtitle);
  });

  it("ne propose aucun téléchargement sur mobile", () => {
    expect(connectionSubtitle("mobile")).toBe("La liaison se fait depuis votre ordinateur.");
  });
});

describe("annonce vocale de la connexion (#252)", () => {
  it("se tait dans la fenêtre de liaison, qui annonce elle-même le résultat", () => {
    expect(announcesConnection("connection")).toBe(false);
    expect(announcesConnection("settings")).toBe(true);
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

describe("fenêtre « Mon équipe » (#374)", () => {
  it("est une fenêtre comme les autres : une seule à la fois", () => {
    expect(PANEL_IDS).toContain("team");
    expect(panelReducer(null, { type: "open", panel: "team" })).toBe("team");
    expect(panelReducer("team", { type: "open", panel: "shop" })).toBe("shop");
    expect(panelReducer("team", { type: "close" })).toBeNull();
    expect(PANEL_VIEWS.team.title).toBe("Mon équipe");
  });

  it("n'a jamais sa fermeture bloquée par une opération d'une autre fenêtre", () => {
    expect(closeBlockedReason("team", { hiring: true, building: true, officeAction: true })).toBe(
      undefined,
    );
  });
});

describe("guardPanelAction protège la saisie d'une consigne de bureau (#445)", () => {
  it("« Mes bureaux » avec une saisie modifiée : avertir au lieu de fermer", () => {
    expect(guardPanelAction("offices", { type: "close" }, true)).toBe("warn");
    expect(guardPanelAction("offices", { type: "close" }, false)).toBe("apply");
  });
});

describe("holdsPendingDraft : la saisie en attente de la fenêtre ouverte (#445)", () => {
  it("lit celle des consignes dans « Mes bureaux »", () => {
    expect(holdsPendingDraft("offices", { team: false, offices: true })).toBe(true);
    expect(holdsPendingDraft("offices", { team: true, offices: false })).toBe(false);
  });

  it("lit celle de la fiche dans « Mon équipe », aucune ailleurs", () => {
    expect(holdsPendingDraft("team", { team: true, offices: false })).toBe(true);
    expect(holdsPendingDraft("shop", { team: true, offices: true })).toBe(false);
    expect(holdsPendingDraft(null, { team: true, offices: true })).toBe(false);
  });
});

describe("constat 1 : guardPanelAction protège la saisie de la fiche", () => {
  it("sans modification en attente : l'action s'applique", () => {
    expect(guardPanelAction("team", { type: "close" }, false)).toBe("apply");
  });

  it("fermer la fenêtre avec des modifications : avertir", () => {
    expect(guardPanelAction("team", { type: "close" }, true)).toBe("warn");
  });

  it("ouvrir Boutique, Bureaux ou Tâches à la place : avertir", () => {
    expect(guardPanelAction("team", { type: "open", panel: "shop" }, true)).toBe("warn");
    expect(guardPanelAction("team", { type: "open", panel: "offices" }, true)).toBe("warn");
    expect(guardPanelAction("team", { type: "open", panel: "tasks" }, true)).toBe("warn");
  });

  it("rouvrir la fenêtre déjà ouverte ne change rien : pas d'avertissement", () => {
    expect(guardPanelAction("team", { type: "open", panel: "team" }, true)).toBe("apply");
  });

  it("fenêtre fermée ou autre fenêtre : jamais d'avertissement", () => {
    expect(guardPanelAction(null, { type: "open", panel: "shop" }, true)).toBe("apply");
    expect(guardPanelAction("shop", { type: "close" }, true)).toBe("apply");
  });
});

describe("demandes d'autorisation selon la fenêtre ouverte (#383)", () => {
  it("sans fenêtre, elles s'affichent sur la page", () => {
    expect(permissionsPlacement(null)).toBe("page");
  });

  it("« Mon équipe » les accueille : on y regarde les agents travailler", () => {
    expect(permissionsPlacement("team")).toBe("window");
  });

  it("les autres fenêtres les masquent jusqu'à leur fermeture", () => {
    for (const panel of PANEL_IDS.filter((id) => id !== "team")) {
      expect(permissionsPlacement(panel)).toBe("hidden");
    }
  });
});
