import { describe, expect, it } from "vitest";
import { availableAliases } from "./model-availability";

const row = (value: string) => ({ value });

describe("availableAliases — modèles accessibles au compte", () => {
  it("un alias est accessible si une ligne porte cette valeur", () => {
    expect(availableAliases([row("sonnet"), row("haiku")])).toEqual({
      status: "known",
      available: ["haiku", "sonnet"],
    });
  });

  it("l'ordre suit MODEL_ALIASES, sans doublon", () => {
    expect(availableAliases([row("opus"), row("haiku"), row("opus")])).toEqual({
      status: "known",
      available: ["haiku", "opus"],
    });
  });

  it("une valeur hors alias est ignorée (l'identifiant de version ne sort jamais)", () => {
    expect(availableAliases([row("default"), row("modele-hors-liste"), row("opus")])).toEqual({
      status: "known",
      available: ["opus"],
    });
  });

  it("un alias absent des lignes est inaccessible", () => {
    const result = availableAliases([row("sonnet")]);
    expect(result).toEqual({ status: "known", available: ["sonnet"] });
  });

  it("liste vide ou sans aucun alias : unknown", () => {
    expect(availableAliases([])).toEqual({ status: "unknown" });
    expect(availableAliases([row("default"), row("claude-x")])).toEqual({ status: "unknown" });
  });
});
