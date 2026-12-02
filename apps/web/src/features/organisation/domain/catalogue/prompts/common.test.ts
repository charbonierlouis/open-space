import { describe, expect, it } from "vitest";
import { MAX_PROMPT_LENGTH } from "../../agent";
import { RECRUITMENT_CATALOGUE } from "../../recruitment-catalogue";
import { COMMON_PROMPT, composePrompt } from "./common";

const occurrences = (text: string, part: string) => text.split(part).length - 1;

describe("socle commun des prompts", () => {
  it("contient les trois sections partagées, dont la règle sur l'enchaînement des agents", () => {
    expect(COMMON_PROMPT).toContain("## Fichiers, commandes et sécurité");
    expect(COMMON_PROMPT).toContain(
      "## Sobriété : chaque lecture et chaque mot coûtent des crédits",
    );
    expect(COMMON_PROMPT).toContain("## Format et ton");
    expect(COMMON_PROMPT).toContain("Tu ne désignes jamais qui doit prendre la suite");
  });

  it("place le socle une seule fois, après le prompt du métier", () => {
    const prompt = composePrompt("Tu es Test, testeur.");
    expect(prompt.startsWith("Tu es Test, testeur.")).toBe(true);
    expect(prompt.endsWith(COMMON_PROMPT)).toBe(true);
    expect(occurrences(prompt, COMMON_PROMPT)).toBe(1);
  });

  it("nettoie les espaces superflus autour du prompt du métier", () => {
    expect(composePrompt("  Tu es Test.\n\n")).toBe(`Tu es Test.\n\n${COMMON_PROMPT}`);
  });

  it("refuse un prompt de métier vide", () => {
    expect(() => composePrompt("   ")).toThrow();
  });

  it("refuse un prompt qui inclut déjà le socle (pas de doublon)", () => {
    expect(() => composePrompt(composePrompt("Tu es Test."))).toThrow();
  });
});

describe("catalogue et socle commun", () => {
  it.each(RECRUITMENT_CATALOGUE.map((profile) => [profile.id, profile] as const))(
    "le prompt du profil %s se termine par le socle, une seule fois, sous la limite de longueur",
    (_id, profile) => {
      const prompt = profile.draft.systemPrompt;
      expect(prompt.endsWith(COMMON_PROMPT)).toBe(true);
      expect(occurrences(prompt, COMMON_PROMPT)).toBe(1);
      expect(prompt.length).toBeLessThan(MAX_PROMPT_LENGTH);
    },
  );
});
