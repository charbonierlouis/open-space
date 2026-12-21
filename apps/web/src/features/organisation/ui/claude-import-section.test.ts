import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ToolImportTarget } from "../application/import-installed-tools";
import type { ClaudeConnectorsBridge } from "../application/claude-connectors-bridge";
import type { ToolDiscoveryBridge } from "../application/tool-discovery-bridge";
import { ClaudeImportSection } from "./claude-import-section";

const bridge: ToolDiscoveryBridge = {
  discover: () => true,
  subscribe: () => () => {},
};
const target: ToolImportTarget = { add: async () => null };

const html = (available: boolean) =>
  renderToStaticMarkup(
    createElement(ClaudeImportSection, { access: { available, bridge }, existing: [], target }),
  );

describe("bouton « Importer depuis Claude » (#148)", () => {
  it("absent quand le bridge n'est pas relié, ou sous la v16", () => {
    const markup = html(false);
    expect(markup).not.toContain("Importer depuis Claude");
    expect(markup).not.toContain("<button");
  });

  it("présent quand l'import est disponible, et la boîte fermée par défaut", () => {
    const markup = html(true);
    expect(markup).toContain("Importer depuis Claude");
    expect(markup).not.toContain("<dialog");
  });
});

describe("bouton « Importer depuis Claude » avec Claude Desktop (#359)", () => {
  const connectors = {} as ClaudeConnectorsBridge;
  const markup = (desktop: { available: boolean } | undefined, available = true) =>
    renderToStaticMarkup(
      createElement(ClaudeImportSection, {
        access: { available, bridge },
        existing: [],
        target,
        ...(desktop && {
          claudeDesktopAccess: { available: desktop.available, bridge: connectors },
        }),
      }),
    );

  it("le bouton reste visible sous la v29 (plugins seuls), sans erreur ni groupe", () => {
    const html = markup({ available: false });
    expect(html).toContain("Importer depuis Claude");
    expect(html).not.toContain("Claude Desktop");
  });

  it("la boîte « Créer une entreprise » (sans accès Desktop) garde le comportement des plugins", () => {
    expect(markup(undefined)).toContain("Importer depuis Claude");
  });
});
