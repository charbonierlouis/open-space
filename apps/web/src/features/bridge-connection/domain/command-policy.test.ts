import { TOOL_DISCOVERY_PROTOCOL_VERSION } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { isCommandAllowedAt, supportsToolDiscovery } from "./command-policy";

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

describe("isCommandAllowedAt (#148)", () => {
  it.each(["tools.discover", "tools.store_secrets"])(
    "%s n'est envoyée qu'à partir de la v16 négociée",
    (type) => {
      expect(isCommandAllowedAt(type, 15)).toBe(false);
      expect(isCommandAllowedAt(type, null)).toBe(false);
      expect(isCommandAllowedAt(type, 16)).toBe(true);
    },
  );

  it("les autres commandes ne dépendent pas de la version négociée", () => {
    expect(isCommandAllowedAt("tools.check", 12)).toBe(true);
    expect(isCommandAllowedAt("tool.link", null)).toBe(true);
  });
});
