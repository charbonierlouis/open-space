import type { ModelAvailability } from "@open-space/shared";
import { describe, expect, it } from "vitest";
import {
  MODEL_CHOICES,
  checkModelChoice,
  isSelectable,
  modelChoiceOf,
  modelChoiceToModel,
} from "./model-choice";

describe("choix de modèle", () => {
  it("propose le modèle par défaut puis les trois alias", () => {
    expect(MODEL_CHOICES).toEqual(["default", "haiku", "sonnet", "opus"]);
  });

  it("« default » se stocke « » ; un alias se stocke tel quel", () => {
    expect(modelChoiceToModel("default")).toBe("");
    expect(modelChoiceToModel("haiku")).toBe("haiku");
    expect(modelChoiceToModel("sonnet")).toBe("sonnet");
    expect(modelChoiceToModel("opus")).toBe("opus");
  });

  it("relit le modèle stocké : défaut, alias, ou « custom » pour tout autre identifiant", () => {
    expect(modelChoiceOf("")).toBe("default");
    expect(modelChoiceOf("opus")).toBe("opus");
    expect(modelChoiceOf("claude-sonnet-4-5")).toBe("custom");
    expect(modelChoiceOf("Opus")).toBe("custom");
  });

  it("aller-retour pour chaque choix", () => {
    for (const choice of MODEL_CHOICES) {
      expect(modelChoiceOf(modelChoiceToModel(choice))).toBe(choice);
    }
  });
});

describe("isSelectable : accessibilité, pour l'affichage seulement", () => {
  const known = (...available: ("haiku" | "sonnet" | "opus")[]): ModelAvailability => ({
    status: "known",
    available,
  });

  it("le modèle par défaut est toujours choisissable", () => {
    expect(isSelectable("default", known())).toBe(true);
    expect(isSelectable("default", { status: "unknown" })).toBe(true);
  });

  it("modèles accessibles inconnus : tout est choisissable", () => {
    for (const choice of MODEL_CHOICES) {
      expect(isSelectable(choice, { status: "unknown" })).toBe(true);
    }
  });

  it("modèles accessibles connus : seuls ceux de la liste", () => {
    const availability = known("haiku", "sonnet");
    expect(isSelectable("haiku", availability)).toBe(true);
    expect(isSelectable("sonnet", availability)).toBe(true);
    expect(isSelectable("opus", availability)).toBe(false);
  });
});

describe("checkModelChoice : écriture", () => {
  it("accepte la chaîne vide et les alias (texte rogné)", () => {
    expect(checkModelChoice("")).toEqual({ ok: true, value: "" });
    expect(checkModelChoice(" opus ")).toEqual({ ok: true, value: "opus" });
    expect(checkModelChoice("haiku")).toEqual({ ok: true, value: "haiku" });
  });

  it.each(["claude-sonnet-4-5", "Opus", "default", "--help", "a".repeat(101)])(
    "refuse %s",
    (raw) => {
      expect(checkModelChoice(raw)).toMatchObject({
        ok: false,
        error: { code: "invalid", field: "model" },
      });
    },
  );
});
