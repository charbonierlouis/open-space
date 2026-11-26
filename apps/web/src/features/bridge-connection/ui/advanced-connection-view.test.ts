import { DEFAULT_BRIDGE_PORT } from "@open-space/shared/contracts";
import { describe, expect, it } from "vitest";
import { ADVANCED_TEXT, portError } from "./advanced-connection-view";

describe("réglages avancés de la connexion", () => {
  it("les mots techniques sont tolérés ici : port et code enregistré", () => {
    expect(ADVANCED_TEXT.title).toBe("Réglages avancés");
    expect(ADVANCED_TEXT.portLabel).toBe("Port de l'assistant");
    expect(ADVANCED_TEXT.forget).toBe("Oublier le code enregistré");
  });

  it("l'aide rappelle que le code n'est gardé que dans l'onglet", () => {
    expect(ADVANCED_TEXT.codeHelp).toContain("cet onglet");
    expect(ADVANCED_TEXT.codeHelp).toContain("chaque nouvel onglet");
    expect(ADVANCED_TEXT.codeHelp).toContain("stockage de l'onglet est indisponible");
    expect(ADVANCED_TEXT.codeHelp).toContain("rechargement");
  });

  it("le port par défaut est celui du protocole", () => {
    expect(ADVANCED_TEXT.portHelp).toContain(String(DEFAULT_BRIDGE_PORT));
  });

  it("portError : vide ou valide n'est pas une erreur, le reste oui", () => {
    expect(portError("")).toBeNull();
    expect(portError("4317")).toBeNull();
    expect(portError("0")).toBe("Port invalide (1 à 65535).");
    expect(portError("70000")).toBe("Port invalide (1 à 65535).");
    expect(portError("12.5")).toBe("Port invalide (1 à 65535).");
  });
});
