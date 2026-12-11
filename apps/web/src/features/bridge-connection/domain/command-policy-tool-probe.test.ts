import { TOOL_PROBE_PROTOCOL_VERSION } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { isCommandAllowedAt, supportsToolProbe } from "./command-policy";

describe("supportsToolProbe : détection d'un serveur MCP par son adresse (#192)", () => {
  it("exige la version négociée du protocole v20", () => {
    expect(TOOL_PROBE_PROTOCOL_VERSION).toBe(20);
    expect(supportsToolProbe(20)).toBe(true);
    expect(supportsToolProbe(21)).toBe(true);
    expect(supportsToolProbe(19)).toBe(false);
    expect(supportsToolProbe(12)).toBe(false);
  });

  it("refuse sans version négociée (formulaire « Avancé »)", () => {
    expect(supportsToolProbe(null)).toBe(false);
  });
});

describe("isCommandAllowedAt : tools.probe (#192)", () => {
  it("n'est envoyée qu'à partir de la v20 négociée", () => {
    expect(isCommandAllowedAt("tools.probe", 19)).toBe(false);
    expect(isCommandAllowedAt("tools.probe", null)).toBe(false);
    expect(isCommandAllowedAt("tools.probe", 20)).toBe(true);
  });
});
