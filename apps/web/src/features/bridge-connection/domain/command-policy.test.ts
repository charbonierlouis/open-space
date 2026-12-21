import {
  CLAUDE_CONNECTORS_PROTOCOL_VERSION,
  CLAUDE_DESKTOP_IMPORT_PROTOCOL_VERSION,
  CONNECTOR_TRUST_PROTOCOL_VERSION,
  TOOL_DISCOVERY_PROTOCOL_VERSION,
} from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import {
  isClaudeConnectorsAvailable,
  isClaudeDesktopImportAvailable,
  isCommandAllowedAt,
  isToolDiscoveryAvailable,
  supportsClaudeConnectors,
  supportsClaudeDesktopImport,
  supportsConnectorTrust,
  supportsToolDiscovery,
} from "./command-policy";

describe("supportsToolDiscovery (#148)", () => {
  it("exige la version négociée du protocole v16", () => {
    expect(TOOL_DISCOVERY_PROTOCOL_VERSION).toBe(16);
    expect(supportsToolDiscovery(16)).toBe(true);
    expect(supportsToolDiscovery(17)).toBe(true);
    expect(supportsToolDiscovery(15)).toBe(false);
    expect(supportsToolDiscovery(12)).toBe(false);
  });

  it("refuse sans version négociée", () => {
    expect(supportsToolDiscovery(null)).toBe(false);
  });
});

describe("claude.login (#216)", () => {
  it("n'est envoyée qu'à partir de la v25 négociée", () => {
    expect(isCommandAllowedAt("claude.login", 24)).toBe(false);
    expect(isCommandAllowedAt("claude.login", null)).toBe(false);
    expect(isCommandAllowedAt("claude.login", 25)).toBe(true);
    // claude.check, lui, existe depuis longtemps.
    expect(isCommandAllowedAt("claude.check", 12)).toBe(true);
  });
});

describe("isCommandAllowedAt (#148)", () => {
  it("tools.discover n'est envoyée qu'à partir de la v16 négociée", () => {
    expect(isCommandAllowedAt("tools.discover", 15)).toBe(false);
    expect(isCommandAllowedAt("tools.discover", null)).toBe(false);
    expect(isCommandAllowedAt("tools.discover", 16)).toBe(true);
  });

  it("les autres commandes ne dépendent pas de la version négociée", () => {
    expect(isCommandAllowedAt("tools.check", 12)).toBe(true);
    expect(isCommandAllowedAt("tool.link", null)).toBe(true);
  });
});

describe("isToolDiscoveryAvailable : bouton « Importer depuis mon Claude » (#148)", () => {
  it("relié et version négociée 16 : disponible", () => {
    expect(isToolDiscoveryAvailable({ status: "connected", negotiatedProtocolVersion: 16 })).toBe(
      true,
    );
  });

  it("relié mais version 15, ou version inconnue : indisponible", () => {
    expect(isToolDiscoveryAvailable({ status: "connected", negotiatedProtocolVersion: 15 })).toBe(
      false,
    );
    expect(isToolDiscoveryAvailable({ status: "connected", negotiatedProtocolVersion: null })).toBe(
      false,
    );
  });

  it.each(["connecting", "disconnected", "update_required", "idle"] as const)(
    "%s : indisponible même en v16",
    (status) => {
      expect(isToolDiscoveryAvailable({ status, negotiatedProtocolVersion: 16 })).toBe(false);
    },
  );
});

describe("autorisation automatique d'un connecteur (#297)", () => {
  it("connector.trust n'est envoyée qu'à partir de la v28", () => {
    expect(isCommandAllowedAt("connector.trust", CONNECTOR_TRUST_PROTOCOL_VERSION - 1)).toBe(false);
    expect(isCommandAllowedAt("connector.trust", null)).toBe(false);
    expect(isCommandAllowedAt("connector.trust", CONNECTOR_TRUST_PROTOCOL_VERSION)).toBe(true);
  });

  it("supportsConnectorTrust : refuse sans version négociée ou en v27", () => {
    expect(supportsConnectorTrust(null)).toBe(false);
    expect(supportsConnectorTrust(27)).toBe(false);
    expect(supportsConnectorTrust(28)).toBe(true);
  });
});

describe("connecteurs Claude Code (#290)", () => {
  it("le protocole des connecteurs est la v27", () => {
    expect(CLAUDE_CONNECTORS_PROTOCOL_VERSION).toBe(27);
  });

  it.each(["connectors.list", "connector.add", "connector.login", "connector.remove"])(
    "%s n'est envoyée qu'à partir de la version négociée des connecteurs",
    (type) => {
      expect(isCommandAllowedAt(type, CLAUDE_CONNECTORS_PROTOCOL_VERSION - 1)).toBe(false);
      expect(isCommandAllowedAt(type, null)).toBe(false);
      expect(isCommandAllowedAt(type, CLAUDE_CONNECTORS_PROTOCOL_VERSION)).toBe(true);
      expect(isCommandAllowedAt(type, CLAUDE_CONNECTORS_PROTOCOL_VERSION + 1)).toBe(true);
    },
  );

  it("supportsClaudeConnectors : refuse sans version négociée ou en dessous", () => {
    expect(supportsClaudeConnectors(null)).toBe(false);
    expect(supportsClaudeConnectors(26)).toBe(false);
    expect(supportsClaudeConnectors(27)).toBe(true);
  });

  it("isClaudeConnectorsAvailable : ordinateur relié ET version négociée", () => {
    expect(
      isClaudeConnectorsAvailable({ status: "connected", negotiatedProtocolVersion: 27 }),
    ).toBe(true);
    expect(
      isClaudeConnectorsAvailable({ status: "connected", negotiatedProtocolVersion: null }),
    ).toBe(false);
    expect(
      isClaudeConnectorsAvailable({ status: "disconnected", negotiatedProtocolVersion: 27 }),
    ).toBe(false);
  });
});

describe("import des connecteurs de Claude Desktop (#359, v29)", () => {
  it.each(["connectors.discover_claude_desktop", "connector.import"])(
    "%s n'est envoyée qu'à partir de la v29",
    (type) => {
      expect(isCommandAllowedAt(type, CLAUDE_DESKTOP_IMPORT_PROTOCOL_VERSION - 1)).toBe(false);
      expect(isCommandAllowedAt(type, null)).toBe(false);
      expect(isCommandAllowedAt(type, CLAUDE_DESKTOP_IMPORT_PROTOCOL_VERSION)).toBe(true);
    },
  );

  it("supportsClaudeDesktopImport : refuse sans version négociée ou en v28", () => {
    expect(supportsClaudeDesktopImport(null)).toBe(false);
    expect(supportsClaudeDesktopImport(28)).toBe(false);
    expect(supportsClaudeDesktopImport(29)).toBe(true);
  });

  it("isClaudeDesktopImportAvailable : ordinateur relié ET v29", () => {
    expect(
      isClaudeDesktopImportAvailable({ status: "connected", negotiatedProtocolVersion: 29 }),
    ).toBe(true);
    expect(
      isClaudeDesktopImportAvailable({ status: "connected", negotiatedProtocolVersion: 28 }),
    ).toBe(false);
    expect(
      isClaudeDesktopImportAvailable({ status: "disconnected", negotiatedProtocolVersion: 29 }),
    ).toBe(false);
  });
});
