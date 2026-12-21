import { describe, expect, it } from "vitest";
import { toolFixture } from "../../../testing/organisation-fixtures";
import {
  accessSaveOutcome,
  toolsUnavailableNote,
  TOOLS_TEXT,
  companyToolsView,
  describeToolsFailure,
  formErrorsOfFailure,
  removalPrompt,
  toolFailureView,
} from "./company-tools-view";

const wiki = toolFixture({ id: "wiki", name: "Wiki", path: "plugins/wiki" });
const plugin = toolFixture({ id: "style", kind: "plugin", name: "Style", path: "plugins/style" });
const browser = { id: "browser", kind: "browser", name: "Navigateur" } as const;

describe("companyToolsView : plugins et navigateur (les connecteurs viennent de Claude Code, #290)", () => {
  it("sans outil : aucun plugin, navigateur éteint, jamais de connecteur", () => {
    const view = companyToolsView({ tools: [] });
    expect(view.plugins).toEqual([]);
    expect(view.browser.on).toBe(false);
    expect(view).not.toHaveProperty("connectors");
    expect(view).not.toHaveProperty("featured");
  });

  it("une ligne de connecteur héritée n'apparaît nulle part", () => {
    const legacy = { id: "docs", kind: "connector", name: "Docs" } as never;
    const view = companyToolsView({ tools: [legacy, plugin] });
    expect(view.plugins.map((p) => p.id)).toEqual(["style"]);
  });

  it("sans information de liaison (création de l'entreprise) : aucun statut", () => {
    const view = companyToolsView({ tools: [plugin] });
    expect(view.plugins[0]!.status).toBeNull();
  });

  it("plugins : nom et chemin local", () => {
    const view = companyToolsView({ tools: [plugin] });
    expect(view.plugins).toEqual([
      { id: "style", name: "Style", initial: "S", on: true, target: "plugins/style", status: null },
    ]);
  });

  it("navigateur : un seul interrupteur, sans statut quand aucune liaison n'est fournie", () => {
    expect(companyToolsView({ tools: [browser] }).browser).toEqual({ on: true, status: null });
    expect(companyToolsView({ tools: [] }).browser).toEqual({ on: false, status: null });
  });

  it("navigateur : l'état fourni par le bridge est repris quand il est activé", () => {
    const links = {
      bridgeLinked: true,
      reports: { [browser.id]: { toolId: browser.id, status: "linked" } },
    } as const;
    expect(companyToolsView({ tools: [browser], links }).browser.status?.label).toBe("Relié");
    expect(companyToolsView({ tools: [], links }).browser.status).toBeNull();
  });

  it("l'état fourni par le bridge est repris par chaque plugin", () => {
    const view = companyToolsView({
      tools: [wiki, plugin],
      links: {
        bridgeLinked: true,
        reports: { style: { toolId: "style", status: "changed" } },
      },
    });
    expect(view.plugins[0]!.status?.label).toBe("Vérification…");
    expect(view.plugins[1]!.status?.label).toBe("Modifié : à relier de nouveau");
    expect(view.plugins[1]!.status?.action?.label).toBe("Relier");
  });

  it("bridge non relié : chaque outil le dit, sans bouton", () => {
    const view = companyToolsView({ tools: [wiki], links: { bridgeLinked: false, reports: {} } });
    expect(view.plugins[0]!.status).toMatchObject({ label: "Bridge non relié", action: null });
  });

  it("le rappel des identifiants et l'avertissement de confiance sont fournis", () => {
    expect(TOOLS_TEXT.credentials).toBe("Vos identifiants restent sur votre ordinateur.");
    expect(TOOLS_TEXT.pluginWarning).toContain("plugins de confiance");
  });
});

describe("describeToolsFailure : refus de l'API en français", () => {
  it("un refus affichable garde le message du serveur", () => {
    expect(
      describeToolsFailure({ kind: "rejected", code: "invalid", message: "URL invalide." }),
    ).toBe("URL invalide.");
  });

  it("indisponible : message neutre qui invite à réessayer", () => {
    expect(describeToolsFailure({ kind: "unavailable" })).toBe(
      "Les outils ne sont pas disponibles pour le moment. Réessayez.",
    );
  });

  it("session perdue : on le dit", () => {
    expect(describeToolsFailure({ kind: "unauthenticated" })).toBe(
      "Votre session a expiré : reconnectez-vous.",
    );
  });
});

describe("removalPrompt : confirmation avant de retirer un outil", () => {
  it("nomme l'outil et prévient de la perte pour les bureaux et agents", () => {
    expect(removalPrompt("GitHub")).toBe(
      "Retirer GitHub ? Les bureaux et agents qui le choisissaient le perdront.",
    );
  });
});

describe("toolFailureView : message et champ d'un refus serveur", () => {
  it("un refus garde son champ", () => {
    expect(
      toolFailureView({
        kind: "rejected",
        code: "invalid",
        message: "URL invalide.",
        field: "url",
      }),
    ).toEqual({ message: "URL invalide.", field: "url" });
  });

  it("indisponible : pas de champ", () => {
    expect(toolFailureView({ kind: "unavailable" }).field).toBeUndefined();
  });
});

describe("formErrorsOfFailure : champ concerné du formulaire", () => {
  const known = ["name", "url"];

  it("un champ connu reçoit le message", () => {
    expect(formErrorsOfFailure({ message: "URL invalide.", field: "url" }, known)).toEqual({
      url: "URL invalide.",
    });
  });

  it("un champ inconnu ou absent : message du formulaire", () => {
    expect(formErrorsOfFailure({ message: "Non.", field: "x" }, known)).toEqual({ form: "Non." });
    expect(formErrorsOfFailure({ message: "Non." }, known)).toEqual({ form: "Non." });
  });
});

describe("accessSaveOutcome : enregistrement des outils après construction ou embauche", () => {
  it("succès : enregistré", () => {
    expect(accessSaveOutcome("office", "Salle", { ok: true })).toEqual({ status: "saved" });
    expect(accessSaveOutcome("agent", "Léa", { ok: true })).toEqual({ status: "saved" });
  });

  it("échec d'un bureau : le message dit qu'il est construit et où régler les outils", () => {
    expect(
      accessSaveOutcome("office", "Salle", { ok: false, error: { kind: "unavailable" } }),
    ).toEqual({
      status: "failed",
      message:
        "Le bureau est construit, mais ses outils n'ont pas été enregistrés : Les outils ne sont pas disponibles pour le moment. Réessayez. Réglez-les dans « Mes bureaux ».",
    });
  });

  it("échec d'un agent : le message nomme l'agent et renvoie à sa fiche", () => {
    const outcome = accessSaveOutcome("agent", "Léa", {
      ok: false,
      error: { kind: "unauthenticated" },
    });
    expect(outcome).toEqual({
      status: "failed",
      message:
        "Léa est embauché(e), mais ses outils n'ont pas été enregistrés : Votre session a expiré : reconnectez-vous. Réglez-les dans sa fiche.",
    });
  });
});

describe("toolsUnavailableNote : outils de l'entreprise indisponibles", () => {
  it("bureau : il aura tous les outils de l'entreprise", () => {
    expect(toolsUnavailableNote("office")).toBe(
      "Outils indisponibles : le bureau aura tous ceux de l'entreprise.",
    );
  });

  it("agent : il aura tous ceux de l'entreprise (ou du bureau)", () => {
    expect(toolsUnavailableNote("agent")).toBe(
      "Outils indisponibles : l'agent aura tous ceux de son bureau.",
    );
  });
});
