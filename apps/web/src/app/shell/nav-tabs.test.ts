import { describe, expect, it } from "vitest";
import { activeTab, NAV_TABS, tabBadge, teamTabLabel } from "./nav-tabs";
import { PANEL_IDS } from "./open-panel";

describe("barre d'onglets (#374)", () => {
  it("présente les rubriques dans l'ordre de la maquette", () => {
    expect(NAV_TABS.map((tab) => tab.label)).toEqual([
      "Équipe",
      "Tâches",
      "Messages",
      "Bureaux",
      "Boutique",
      "Workflows",
      "Livrables",
      "Outils",
    ]);
  });

  it("marque l'onglet de la fenêtre ouverte", () => {
    for (const tab of NAV_TABS) {
      if (tab.id !== "messages") expect(activeTab(tab.id, false)).toBe(tab.id);
    }
  });

  it("rattache les fenêtres secondaires à leur rubrique", () => {
    expect(activeTab("build", false)).toBe("offices");
    expect(activeTab("routines", false)).toBe("workflows");
    expect(activeTab("connection", false)).toBe("computer");
    expect(activeTab("settings", false)).toBe("settings");
  });

  it("« Ma journée » et la scène seule ne marquent aucun onglet", () => {
    expect(activeTab("day", false)).toBeNull();
    expect(activeTab(null, false)).toBeNull();
  });

  it("la discussion marque « Messages », sauf si une fenêtre est ouverte par-dessus", () => {
    expect(activeTab(null, true)).toBe("messages");
    expect(activeTab("tasks", true)).toBe("tasks");
  });

  it("chaque fenêtre est traitée", () => {
    for (const id of PANEL_IDS) expect(() => activeTab(id, false)).not.toThrow();
  });

  it("la pastille « Équipe » porte le nombre d'agents, dit aussi à la voix", () => {
    expect(tabBadge(0)).toBeUndefined();
    expect(tabBadge(6)).toBe("6");
    expect(tabBadge(120)).toBe("99+");
    expect(teamTabLabel(0)).toBe("Équipe");
    expect(teamTabLabel(1)).toBe("Équipe, 1 agent");
    expect(teamTabLabel(6)).toBe("Équipe, 6 agents");
  });
});
