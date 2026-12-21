import { describe, expect, it } from "vitest";
import {
  CLAUDE_DESKTOP_CONNECTOR_REFUSALS,
  CLAUDE_DESKTOP_ENTRY_ID_PATTERN,
  CLAUDE_DESKTOP_IMPORT_FAILURE_REASONS,
  CLAUDE_DESKTOP_IMPORT_PROTOCOL_VERSION,
  CLAUDE_DESKTOP_SOURCE_STATES,
  MAX_CLAUDE_DESKTOP_CONNECTORS,
  MAX_CLAUDE_DESKTOP_SECRET_COUNT,
  MIN_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
} from "./index";

describe("import des connecteurs de Claude Desktop (#358, v29)", () => {
  it("v29 : ajout pur, le minimum reste 27", () => {
    expect(CLAUDE_DESKTOP_IMPORT_PROTOCOL_VERSION).toBe(29);
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(29);
    expect(MIN_PROTOCOL_VERSION).toBe(27);
  });

  it("bornes et listes fermées", () => {
    expect(MAX_CLAUDE_DESKTOP_CONNECTORS).toBe(200);
    expect(MAX_CLAUDE_DESKTOP_SECRET_COUNT).toBe(99);
    expect(CLAUDE_DESKTOP_SOURCE_STATES).toEqual([
      "ok",
      "absent",
      "unreadable",
      "invalid",
      "too_large",
      "unsupported_platform",
    ]);
    expect(CLAUDE_DESKTOP_CONNECTOR_REFUSALS).toHaveLength(6);
    expect(CLAUDE_DESKTOP_IMPORT_FAILURE_REASONS).toHaveLength(10);
  });

  it("identifiant d'entrée : base64url de 1 à 64 caractères", () => {
    expect(CLAUDE_DESKTOP_ENTRY_ID_PATTERN.test("Ab_-09")).toBe(true);
    expect(CLAUDE_DESKTOP_ENTRY_ID_PATTERN.test("")).toBe(false);
    expect(CLAUDE_DESKTOP_ENTRY_ID_PATTERN.test("a b")).toBe(false);
    expect(CLAUDE_DESKTOP_ENTRY_ID_PATTERN.test("a".repeat(65))).toBe(false);
  });
});
