import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ToolImportTarget } from "../application/import-installed-tools";
import type { ToolDiscoveryBridge } from "../application/tool-discovery-bridge";
import { ClaudeImportSection } from "./claude-import-section";

const bridge: ToolDiscoveryBridge = {
  discover: () => true,
  storeSecrets: () => true,
  subscribe: () => () => {},
};
const target: ToolImportTarget = { add: async () => null };

const html = (available: boolean) =>
  renderToStaticMarkup(
    createElement(ClaudeImportSection, { access: { available, bridge }, existing: [], target }),
  );

describe("bouton « Importer depuis mon Claude » (#148)", () => {
  it("absent quand le bridge n'est pas relié, ou sous la v16", () => {
    const markup = html(false);
    expect(markup).not.toContain("Importer depuis mon Claude");
    expect(markup).not.toContain("<button");
  });

  it("présent quand l'import est disponible, et la boîte fermée par défaut", () => {
    const markup = html(true);
    expect(markup).toContain("Importer depuis mon Claude");
    expect(markup).not.toContain("<dialog");
  });
});
