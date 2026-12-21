import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ClaudeConnectorsBridge } from "../application/claude-connectors-bridge";
import { CONNECTORS_TEXT } from "./claude-connectors-view";
import { CompanyToolsEditor } from "./company-tools-editor";

// Recette (QA) de l'issue #290 côté écran « Outils » : plus de connecteur « à connecter » dans la
// liste des outils de l'entreprise (ni catalogue en vedette, ni ajout par adresse) ; les connecteurs
// viennent de Claude Code, les plugins et le navigateur restent des outils de l'entreprise.

const bridge: ClaudeConnectorsBridge = {
  list: () => true,
  add: () => "unavailable" as never,
  remove: () => "unavailable" as never,
  login: () => true,
  subscribe: () => () => {},
} as unknown as ClaudeConnectorsBridge;

const html = (available: boolean) =>
  renderToStaticMarkup(
    createElement(CompanyToolsEditor, {
      tools: [],
      links: { bridgeLinked: available, reports: {} },
      claudeConnectors: { available, trustSupported: false, bridge },
      onAdd: async () => null,
      onRemove: async () => null,
    }),
  );

describe("#290 : écran des outils de l'entreprise", () => {
  it("n'offre plus de connexion de connecteur en vedette ni d'ajout par adresse", () => {
    const out = html(true);
    for (const absent of ["Slack", "Jira", "GitHub", "GitLab", "Notion", "Avancé", "Détecter"]) {
      expect(out, absent).not.toContain(absent);
    }
    expect(out).not.toMatch(/serveur MCP/i);
  });

  it("ordinateur non relié : invite à relier l'ordinateur pour voir les connecteurs", () => {
    expect(html(false)).toContain(
      "Reliez votre ordinateur pour voir les connecteurs de Claude Code",
    );
    expect(CONNECTORS_TEXT.notLinked).toBe(
      "Reliez votre ordinateur pour voir les connecteurs de Claude Code",
    );
  });

  it("garde les sections Connecteurs et Plugins, et le navigateur", () => {
    const out = html(true);
    expect(out).toContain("Connecteurs");
    expect(out).toContain("Plugins");
    expect(out).toContain("Navigateur");
  });

  it("les cibles tactiles des boutons font au moins 44 px", () => {
    const buttons = [...html(true).matchAll(/<button[^>]*>/g)].map((m) => m[0]);
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons)
      expect(button, button).toMatch(/min-h-11|h-11|size-11|min-h-\[44px\]/);
  });
});
