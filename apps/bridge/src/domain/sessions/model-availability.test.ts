import { describe, expect, it } from "vitest";
import { availableAliases } from "./model-availability";

const row = (value: string, resolvedModel?: string) => ({
  value,
  ...(resolvedModel ? { resolvedModel } : {}),
});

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

  it("catalogue réel sans alias exact pour Opus et Sonnet : les trois sont accessibles (#451)", () => {
    const rows = [
      row("default", "claude-opus-5-6"),
      row("haiku", "claude-haiku-5-5"),
      row("claude-sonnet-5-5", "claude-sonnet-5-5"),
    ];
    expect(availableAliases(rows)).toEqual({
      status: "known",
      available: ["haiku", "sonnet", "opus"],
    });
  });

  it.each(["claude-opus-5-5", "opus[1m]", "us.anthropic.claude-opus-4-5-v1:0"])(
    "la famille est reconnue dans la valeur %s",
    (value) => {
      expect(availableAliases([row(value)])).toEqual({ status: "known", available: ["opus"] });
    },
  );

  it("une famille absente reste inaccessible, une autre famille est ignorée", () => {
    const rows = [row("default", "claude-sonnet-5-6"), row("fable", "claude-fable-5-2")];
    expect(availableAliases(rows)).toEqual({ status: "known", available: ["sonnet"] });
  });

  it("un alias contenu dans un mot plus long n'est pas une famille", () => {
    expect(availableAliases([row("opusplan")])).toEqual({ status: "unknown" });
  });
});
