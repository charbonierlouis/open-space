import { describe, expect, it } from "vitest";
import { toolFixture } from "../../../testing/organisation-fixtures";
import {
  CONNECTOR_SUGGESTIONS,
  TOOLS_TEXT,
  companyToolsView,
  connectorStatus,
  describeToolsFailure,
} from "./company-tools-view";

const github = toolFixture({ id: "github", name: "GitHub", url: "https://example.com/mcp" });
const local = toolFixture({
  id: "mon-serveur",
  name: "Mon serveur",
  transport: "stdio",
  url: undefined,
  command: "npx mon-serveur",
});
const plugin = toolFixture({ id: "style", kind: "plugin", name: "Style", path: "plugins/style" });
const browser = { id: "browser", kind: "browser", name: "Navigateur" } as const;

describe("connectorStatus : état d'un connecteur", () => {
  it("sans état fourni (le bridge n'en donne pas encore) : « À relier », connexion au premier usage", () => {
    expect(connectorStatus(github)).toEqual({
      linked: false,
      label: "À relier",
      detail: "connexion demandée au premier usage",
      text: "À relier : connexion demandée au premier usage",
    });
  });

  it("un état « relié » fourni plus tard : « Relié », sans détail", () => {
    expect(connectorStatus(github, { github: "linked" })).toEqual({
      linked: true,
      label: "Relié",
      detail: null,
      text: "Relié",
    });
  });

  it("l'état d'un autre connecteur ne s'applique pas", () => {
    expect(connectorStatus(github, { notion: "linked" }).linked).toBe(false);
  });
});

describe("companyToolsView : outils de l'entreprise, par famille", () => {
  it("sans outil : aucun connecteur relié, les courants proposés éteints, navigateur éteint", () => {
    const view = companyToolsView({ tools: [] });
    expect(view.connectors).toEqual([]);
    expect(view.plugins).toEqual([]);
    expect(view.browser.on).toBe(false);
    expect(view.suggestions.map((s) => s.name)).toEqual(CONNECTOR_SUGGESTIONS.map((s) => s.name));
    expect(view.suggestions.every((s) => !s.on)).toBe(true);
  });

  it("un connecteur ajouté : interrupteur allumé, pastille, état « À relier »", () => {
    const view = companyToolsView({ tools: [github, local] });
    expect(view.connectors.map((c) => [c.id, c.name, c.initial, c.on])).toEqual([
      ["github", "GitHub", "G", true],
      ["mon-serveur", "Mon serveur", "M", true],
    ]);
    expect(view.connectors[0]!.status.text).toBe("À relier : connexion demandée au premier usage");
  });

  it("décrit la cible : adresse du serveur, ou commande locale", () => {
    const view = companyToolsView({ tools: [github, local] });
    expect(view.connectors.map((c) => c.target)).toEqual([
      "https://example.com/mcp",
      "Commande locale : npx mon-serveur",
    ]);
  });

  it("un connecteur courant déjà ajouté sort des suggestions", () => {
    const view = companyToolsView({ tools: [github] });
    expect(view.suggestions.map((s) => s.name)).not.toContain("GitHub");
    expect(view.suggestions.length).toBe(CONNECTOR_SUGGESTIONS.length - 1);
  });

  it("plugins : nom et chemin local", () => {
    const view = companyToolsView({ tools: [plugin] });
    expect(view.plugins).toEqual([
      { id: "style", name: "Style", initial: "S", on: true, target: "plugins/style" },
    ]);
  });

  it("navigateur : un seul interrupteur, avec sa note tant qu'il n'est pas utilisable", () => {
    expect(companyToolsView({ tools: [browser] }).browser.on).toBe(true);
    expect(companyToolsView({ tools: [] }).browser.note).toBe(TOOLS_TEXT.browserNote);
  });

  it("l'état fourni par le bridge est repris par chaque connecteur", () => {
    const view = companyToolsView({ tools: [github], states: { github: "linked" } });
    expect(view.connectors[0]!.status.label).toBe("Relié");
  });

  it("le rappel des identifiants et l'avertissement de confiance sont fournis", () => {
    expect(TOOLS_TEXT.credentials).toBe("Vos identifiants restent sur votre ordinateur.");
    expect(TOOLS_TEXT.trust).toBe("N'ajoutez que des connecteurs de confiance.");
  });
});

describe("CONNECTOR_SUGGESTIONS : connecteurs courants", () => {
  it("nomme GitHub, Notion, Google Drive, Slack et Linear", () => {
    expect(CONNECTOR_SUGGESTIONS.map((s) => s.name)).toEqual([
      "GitHub",
      "Notion",
      "Google Drive",
      "Slack",
      "Linear",
    ]);
  });

  it("une adresse pré-remplie est toujours en https ; sinon l'adresse reste à saisir", () => {
    for (const suggestion of CONNECTOR_SUGGESTIONS) {
      if (suggestion.url !== undefined) expect(suggestion.url.startsWith("https://")).toBe(true);
    }
    expect(CONNECTOR_SUGGESTIONS.some((s) => s.url === undefined)).toBe(true);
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
