import { describe, expect, it } from "vitest";
import type { ModelAvailability } from "../domain/model-choice";
import {
  MODEL_EFFECT_NOTE,
  describeModelChangeFailure,
  effectiveModelChoice,
  modelBadgeLabel,
  modelChangedMessage,
  modelChoiceView,
} from "./model-choice-view";

const unknown: ModelAvailability = { status: "unknown" };
const known = (...available: ("haiku" | "sonnet" | "opus")[]): ModelAvailability => ({
  status: "known",
  available,
});

describe("choix « Modèle Claude » : les quatre options", () => {
  const view = modelChoiceView({ selected: "sonnet", recommended: null, availability: unknown });

  it("propose Par défaut, Haiku, Sonnet, Opus, dans cet ordre", () => {
    expect(view.options.map((option) => option.label)).toEqual([
      "Par défaut",
      "Haiku",
      "Sonnet",
      "Opus",
    ]);
    expect(view.options.map((option) => option.choice)).toEqual([
      "default",
      "haiku",
      "sonnet",
      "opus",
    ]);
  });

  it("décrit chaque choix en mots simples", () => {
    expect(view.options.map((option) => option.tagline)).toEqual([
      "Suit le modèle par défaut de votre compte",
      "Rapide et économe",
      "Équilibré",
      "Le plus capable",
    ]);
    for (const option of view.options) expect(option.description).not.toBe("");
  });

  it("n'affiche jamais d'identifiant de version", () => {
    const text = JSON.stringify(view);
    expect(text).not.toMatch(/claude-|\d{4}-?\d{2}|\b\d+\.\d+\b|latest/i);
  });

  it("coche le choix courant, et lui seul", () => {
    expect(view.options.filter((option) => option.selected).map((option) => option.choice)).toEqual(
      ["sonnet"],
    );
    expect(view.custom).toBeNull();
  });
});

describe("jauges décrites en texte", () => {
  const view = modelChoiceView({ selected: "default", recommended: null, availability: unknown });
  const byChoice = (choice: string) => view.options.find((option) => option.choice === choice)!;

  it("trois jauges par modèle : rapidité, puissance, consommation", () => {
    for (const choice of ["haiku", "sonnet", "opus"]) {
      expect(byChoice(choice).gauges.map((gauge) => gauge.label)).toEqual([
        "Rapidité",
        "Puissance",
        "Consommation",
      ]);
    }
  });

  it("Haiku : très rapide, puissance correcte, consommation faible", () => {
    expect(byChoice("haiku").gauges.map((gauge) => gauge.text)).toEqual([
      "Rapidité : très rapide (3 sur 3)",
      "Puissance : correcte (1 sur 3)",
      "Consommation : faible (1 sur 3)",
    ]);
  });

  it("Sonnet est au milieu partout", () => {
    expect(byChoice("sonnet").gauges.map((gauge) => gauge.level)).toEqual([2, 2, 2]);
  });

  it("Opus : le plus puissant et le plus gourmand, le moins rapide", () => {
    expect(byChoice("opus").gauges.map((gauge) => gauge.text)).toEqual([
      "Rapidité : plus posé (1 sur 3)",
      "Puissance : maximale (3 sur 3)",
      "Consommation : élevée (3 sur 3)",
    ]);
  });

  it("Par défaut n'a pas de jauge : tout dépend du modèle du compte", () => {
    expect(byChoice("default").gauges).toEqual([]);
    expect(byChoice("default").summary).toContain("modèle par défaut de votre compte");
  });

  it("un résumé lisible d'un trait pour les lecteurs d'écran", () => {
    expect(byChoice("haiku").summary).toBe(
      "Rapidité : très rapide (3 sur 3). Puissance : correcte (1 sur 3). Consommation : faible (1 sur 3).",
    );
  });
});

describe("badge « Conseillé »", () => {
  it("n'apparaît que sur le modèle recommandé", () => {
    const view = modelChoiceView({
      selected: "opus",
      recommended: "opus",
      availability: unknown,
    });
    expect(view.options.map((option) => [option.choice, option.badge])).toEqual([
      ["default", null],
      ["haiku", null],
      ["sonnet", null],
      ["opus", "Conseillé"],
    ]);
  });

  it("aucun badge sans recommandation (création d'un agent)", () => {
    const view = modelChoiceView({ selected: "sonnet", recommended: null, availability: unknown });
    expect(view.options.every((option) => option.badge === null)).toBe(true);
  });
});

describe("présélection à l'embauche", () => {
  it("le modèle conseillé est présélectionné tant qu'on n'a rien choisi", () => {
    expect(effectiveModelChoice({ picked: null, recommended: "opus", availability: unknown })).toBe(
      "opus",
    );
  });

  it("le choix de l'utilisateur l'emporte", () => {
    expect(
      effectiveModelChoice({ picked: "haiku", recommended: "opus", availability: unknown }),
    ).toBe("haiku");
  });

  it("le conseillé inaccessible au compte laisse place au modèle par défaut", () => {
    expect(
      effectiveModelChoice({
        picked: null,
        recommended: "opus",
        availability: known("haiku", "sonnet"),
      }),
    ).toBe("default");
  });

  it("le conseillé accessible reste présélectionné", () => {
    expect(
      effectiveModelChoice({ picked: null, recommended: "opus", availability: known("opus") }),
    ).toBe("opus");
  });
});

describe("modèles inaccessibles", () => {
  it("grise un modèle absent de la liste des modèles accessibles, avec une explication", () => {
    const view = modelChoiceView({
      selected: "default",
      recommended: null,
      availability: known("haiku", "sonnet"),
    });
    const opus = view.options.find((option) => option.choice === "opus")!;
    expect(opus.disabled).toBe(true);
    expect(opus.unavailableReason).toBe(
      "Votre compte Claude n'a pas accès à ce modèle pour le moment.",
    );
    const others = view.options.filter((option) => option.choice !== "opus");
    expect(others.every((option) => !option.disabled && option.unavailableReason === null)).toBe(
      true,
    );
  });

  it("le modèle par défaut n'est jamais grisé, même sans aucun alias accessible", () => {
    const view = modelChoiceView({
      selected: "default",
      recommended: null,
      availability: known(),
    });
    expect(view.options.find((option) => option.choice === "default")!.disabled).toBe(false);
  });

  it("vérification inconnue : rien n'est grisé", () => {
    const view = modelChoiceView({ selected: "default", recommended: null, availability: unknown });
    expect(view.options.every((option) => !option.disabled)).toBe(true);
  });

  it("le conseillé grisé garde son badge et son explication", () => {
    const view = modelChoiceView({
      selected: "default",
      recommended: "opus",
      availability: known("sonnet"),
    });
    const opus = view.options.find((option) => option.choice === "opus")!;
    expect(opus.badge).toBe("Conseillé");
    expect(opus.disabled).toBe(true);
  });
});

describe("modèle personnalisé", () => {
  const view = modelChoiceView({ selected: "custom", recommended: null, availability: unknown });

  it("n'en coche aucun et le dit, sans afficher l'identifiant", () => {
    expect(view.options.some((option) => option.selected)).toBe(false);
    expect(view.custom).toEqual({
      label: "Modèle personnalisé",
      note: "Cet agent utilise un modèle qui n'est pas dans cette liste. En choisir un ici le remplacera.",
    });
  });
});

describe("badge du modèle (fiche et « Mon équipe »)", () => {
  it("dit le modèle en un mot", () => {
    expect(modelBadgeLabel("")).toBe("Par défaut");
    expect(modelBadgeLabel("haiku")).toBe("Haiku");
    expect(modelBadgeLabel("sonnet")).toBe("Sonnet");
    expect(modelBadgeLabel("opus")).toBe("Opus");
  });

  it("un identifiant hors alias devient « Modèle personnalisé », sans l'identifiant", () => {
    expect(modelBadgeLabel("claude-opus-4-20250514")).toBe("Modèle personnalisé");
  });
});

describe("changement de modèle d'un agent", () => {
  it("dit que le changement prend effet à la prochaine tâche", () => {
    expect(MODEL_EFFECT_NOTE).toBe(
      "Le nouveau modèle sera utilisé dès la prochaine tâche. Une tâche en cours garde son modèle.",
    );
    expect(modelChangedMessage("Margaux", "sonnet")).toBe(
      "Margaux utilisera Sonnet dès la prochaine tâche. Une tâche en cours garde son modèle.",
    );
    expect(modelChangedMessage("Margaux", "default")).toBe(
      "Margaux utilisera le modèle par défaut de votre compte dès la prochaine tâche. Une tâche en cours garde son modèle.",
    );
  });

  it("explique le refus du CEO (ceo_locked)", () => {
    expect(
      describeModelChangeFailure(
        { kind: "rejected", code: "ceo_locked", message: "x" },
        "Le CEO",
      ),
    ).toBe("Le modèle du CEO ne peut pas être modifié : c'est un agent système.");
  });

  it("agent disparu, serveur muet, données pas prêtes, autre refus", () => {
    expect(
      describeModelChangeFailure({ kind: "rejected", code: "not_found", message: "x" }, "Léa"),
    ).toBe("Léa n'est plus dans l'équipe : renvoyé depuis un autre onglet. La liste est à jour.");
    expect(describeModelChangeFailure({ kind: "unavailable" }, "Léa")).toBe(
      "Le serveur n'a pas répondu : le modèle n'a peut-être pas changé (la liste a été relue).",
    );
    expect(describeModelChangeFailure({ kind: "not_ready" }, "Léa")).toMatch(/pas prêt|charg/i);
    expect(
      describeModelChangeFailure({ kind: "rejected", code: "autre", message: "Refusé." }, "Léa"),
    ).toBe("Refusé.");
  });
});
