import { describe, expect, it } from "vitest";
import { isReservedMcpServerName, normalizeMcpServerName } from "./mcp-server-name";

describe("normalizeMcpServerName : nom de serveur tel qu'écrit dans mcp__<serveur>__<outil>", () => {
  it("garde un nom déjà normalisé", () => {
    expect(normalizeMcpServerName("figma")).toBe("figma");
    expect(normalizeMcpServerName("mon-serveur_2")).toBe("mon-serveur_2");
  });

  it("remplace chaque caractère hors [A-Za-z0-9_-] par un tiret bas", () => {
    expect(normalizeMcpServerName("a b")).toBe("a_b");
    expect(normalizeMcpServerName("a.b:c")).toBe("a_b_c");
    expect(normalizeMcpServerName("é")).toBe("_");
  });

  it("connecteur claude.ai : sous-tirets consécutifs fusionnés et extrémités rognées", () => {
    expect(normalizeMcpServerName("claude.ai Figma")).toBe("claude_ai_Figma");
    expect(normalizeMcpServerName("claude.ai  Claude (Docs)")).toBe("claude_ai_Claude_Docs");
  });
});

describe("isReservedMcpServerName : préfixe réservé aux serveurs internes", () => {
  it("refuse open_space et ses dérivés, après normalisation", () => {
    expect(isReservedMcpServerName("open_space")).toBe(true);
    expect(isReservedMcpServerName("open_space_browser")).toBe(true);
    expect(isReservedMcpServerName("open space browser")).toBe(true);
    expect(isReservedMcpServerName("open.space")).toBe(true);
    expect(isReservedMcpServerName("Open Space")).toBe(true);
    expect(isReservedMcpServerName("OPEN_SPACE_Browser")).toBe(true);
  });

  it("accepte les autres noms, même proches", () => {
    expect(isReservedMcpServerName("open_spaces")).toBe(false);
    expect(isReservedMcpServerName("figma")).toBe(false);
    expect(isReservedMcpServerName("my_open_space")).toBe(false);
  });
});
