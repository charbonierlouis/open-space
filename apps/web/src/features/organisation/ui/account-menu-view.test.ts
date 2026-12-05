import { describe, expect, it } from "vitest";
import { accountMenuView, initialsOf } from "./account-menu-view";
import { DEVICE_PAIRING_NOTE } from "./welcome-view";

const identity = { name: "Louis Charbonnier", email: "louis@example.com", imageUrl: null };

describe("accountMenuView : menu du compte", () => {
  it("avec Clerk : identité, entreprise, gérer le compte, réglages de l'ordinateur, déconnexion", () => {
    const view = accountMenuView({ mode: "clerk", identity, companyName: "Studio Louis" });
    expect(view.triggerLabel).toBe("Mon compte");
    expect(view.header).toEqual({
      name: "Louis Charbonnier",
      detail: "louis@example.com",
      initials: "LC",
    });
    expect(view.companyLine).toBe("Mon entreprise · « Studio Louis »");
    expect(view.items.map((item) => [item.key, item.label, item.danger])).toEqual([
      ["manage", "Gérer mon compte", false],
      ["workflows", "Mes workflows", false],
      ["deliverables", "Livrables", false],
      ["tools", "Outils de l'entreprise", false],
      ["computer", "Ordinateur relié sur cet appareil : réglages", false],
      ["signOut", "Se déconnecter", true],
    ]);
    expect(view.deviceNote).toBe(DEVICE_PAIRING_NOTE);
  });

  it("développement sans Clerk : ni gestion du compte ni déconnexion, et le mode est dit", () => {
    const view = accountMenuView({
      mode: "dev-user",
      identity: null,
      companyName: "Mon entreprise",
    });
    expect(view.header.name).toBe("Mode développement");
    expect(view.header.detail).toBe("Sans Clerk (OPEN_SPACE_DEV_USER_ID)");
    expect(view.items.map((item) => item.key)).toEqual([
      "workflows",
      "deliverables",
      "tools",
      "computer",
    ]);
  });

  it("sans nom d'entreprise connu, le menu n'invente rien", () => {
    const view = accountMenuView({ mode: "clerk", identity, companyName: null });
    expect(view.companyLine).toBe("Mon entreprise");
  });

  it("identité sans nom : l'adresse e-mail fait office de nom", () => {
    const view = accountMenuView({
      mode: "clerk",
      identity: { name: "", email: "louis@example.com", imageUrl: null },
      companyName: null,
    });
    expect(view.header.name).toBe("louis@example.com");
    expect(view.header.initials).toBe("L");
  });
});

describe("initialsOf", () => {
  it("prend la première lettre des deux premiers mots, en majuscules", () => {
    expect(initialsOf("louis charbonnier")).toBe("LC");
    expect(initialsOf("Marie-Claire Dupont Martin")).toBe("MD");
    expect(initialsOf("  Ada ")).toBe("A");
    expect(initialsOf("")).toBe("?");
  });
});
