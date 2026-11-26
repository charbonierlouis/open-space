import { describe, expect, it } from "vitest";
import { AGENT_COLORS } from "./agent-palette";
import { checkAgentChanges } from "./agent";
import { RECRUITMENT_CATALOGUE } from "./recruitment-catalogue";

describe("palette des couleurs d'agent", () => {
  it("contient des couleurs #rrggbb en minuscules, toutes distinctes", () => {
    expect(AGENT_COLORS.every((color) => /^#[0-9a-f]{6}$/.test(color))).toBe(true);
    expect(new Set(AGENT_COLORS).size).toBe(AGENT_COLORS.length);
  });

  it("reprend les couleurs du catalogue de recrutement", () => {
    for (const profile of RECRUITMENT_CATALOGUE) {
      expect(AGENT_COLORS).toContain(profile.draft.appearance.color);
    }
  });

  it("offre un vrai choix (au moins dix couleurs)", () => {
    expect(AGENT_COLORS.length).toBeGreaterThanOrEqual(10);
  });

  it("chaque couleur de la palette est acceptée par la validation du domaine", () => {
    for (const color of AGENT_COLORS) {
      expect(checkAgentChanges({ appearance: { color } }).ok).toBe(true);
    }
  });
});
