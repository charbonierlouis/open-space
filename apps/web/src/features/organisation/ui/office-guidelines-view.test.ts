import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture } from "@/testing/organisation-fixtures";
import {
  agentOfficeGuidelines,
  describeGuidelineFailure,
  guidelineCounter,
  guidelineDraftDirty,
  guidelineEscape,
  guidelineFormError,
  guidelinesButton,
  guidelinesCountLine,
  guidelinesHeading,
  guidelinesRemovalNotice,
  neighborGuideline,
  reconcileGuidelineMode,
  SAVE_FAILED_MESSAGE,
  UNCONFIRMED_SAVE_MESSAGE,
  CHANGED_GUIDELINE_MESSAGE,
  REMOVE_FAILED_MESSAGE,
} from "./office-guidelines-view";

const two = [
  { id: "g1", text: "Développement en TDD et DDD obligatoire" },
  { id: "g2", text: "Commits en français" },
];

describe("en-tête de fenêtre et bouton de la carte (#445)", () => {
  it("titre la vue « Consignes » avec le bureau en sous-titre", () => {
    expect(guidelinesHeading("Tech")).toEqual({
      title: "Consignes",
      subtitle: "Bureau « Tech »",
    });
  });

  it("affiche le nombre seulement s'il y a des consignes, aussi dans le nom accessible", () => {
    expect(guidelinesButton("Tech", 0)).toEqual({
      label: "Consignes",
      accessibleName: "Consignes : Tech",
    });
    expect(guidelinesButton("Tech", 2)).toEqual({
      label: "Consignes (2)",
      accessibleName: "Consignes : Tech (2)",
    });
  });
});

describe("liste et saisie (#445)", () => {
  it("accorde la ligne de compte", () => {
    expect(guidelinesCountLine(1)).toBe("1 / 20 consigne, appliquée à chaque tâche");
    expect(guidelinesCountLine(2)).toBe("2 / 20 consignes, appliquées dans cet ordre");
  });

  it("compte les caractères après avoir retiré les espaces de début et de fin", () => {
    expect(guidelineCounter("  abc  ")).toEqual({ text: "3 / 500 caractères", over: false });
    expect(guidelineCounter(` ${"a".repeat(500)} `)).toEqual({
      text: "500 / 500 caractères",
      over: false,
    });
    expect(guidelineCounter("a".repeat(501))).toEqual({
      text: "501 / 500 caractères",
      over: true,
    });
  });

  it("n'affiche l'erreur du domaine qu'après une tentative d'enregistrement", () => {
    expect(guidelineFormError("", false)).toBeNull();
    expect(guidelineFormError("   ", true)).toBe(
      "La consigne est vide. Écrivez une règle, puis enregistrez.",
    );
    expect(guidelineFormError("a".repeat(501), true)).toBe(
      "La consigne dépasse 500 caractères. Raccourcissez-la de 1 caractère.",
    );
    expect(guidelineFormError("ok", true)).toBeNull();
  });

  it("sait si la saisie a été modifiée", () => {
    expect(guidelineDraftDirty({ kind: "add" }, "  ")).toBe(false);
    expect(guidelineDraftDirty({ kind: "add" }, "a")).toBe(true);
    expect(guidelineDraftDirty({ kind: "edit", id: "g1", original: "a" }, "a")).toBe(false);
    expect(guidelineDraftDirty({ kind: "edit", id: "g1", original: "a" }, "b")).toBe(true);
    expect(guidelineDraftDirty({ kind: "list" }, "b")).toBe(false);
  });

  it("Échap ferme d'abord la saisie intacte ou la confirmation, et retient une saisie modifiée", () => {
    expect(guidelineEscape({ kind: "list" }, "")).toBe("window");
    expect(guidelineEscape({ kind: "remove", id: "g1" }, "")).toBe("close_form");
    expect(guidelineEscape({ kind: "add" }, "")).toBe("close_form");
    expect(guidelineEscape({ kind: "add" }, "a")).toBe("keep");
  });
});

describe("échecs (#445)", () => {
  it("dit que l'enregistrement n'est pas confirmé quand la réponse a pu se perdre", () => {
    expect(UNCONFIRMED_SAVE_MESSAGE).toBe(
      "Enregistrement non confirmé. Votre texte est conservé : vérifiez la liste avant de réessayer.",
    );
    expect(describeGuidelineFailure({ kind: "unavailable" }, "save")).toBe(
      UNCONFIRMED_SAVE_MESSAGE,
    );
  });

  it("dit que le texte est conservé quand l'échec est certain", () => {
    expect(SAVE_FAILED_MESSAGE).toBe(
      "La consigne n'a pas été enregistrée. Votre texte est conservé : réessayez.",
    );
    expect(describeGuidelineFailure({ kind: "not_ready" }, "save")).toBe(SAVE_FAILED_MESSAGE);
    expect(
      describeGuidelineFailure(
        { kind: "rejected", code: "internal_error", message: "Erreur interne." },
        "save",
      ),
    ).toBe(SAVE_FAILED_MESSAGE);
  });

  it("affiche le message d'un refus précis ou d'une saisie refusée", () => {
    expect(describeGuidelineFailure({ kind: "invalid", message: "Vide." }, "save")).toBe("Vide.");
    for (const code of ["not_found", "guideline_limit_reached", "unauthenticated", "invalid"]) {
      expect(describeGuidelineFailure({ kind: "rejected", code, message: "Précis." }, "save")).toBe(
        "Précis.",
      );
    }
  });

  it("a son propre message pour une suppression", () => {
    expect(describeGuidelineFailure({ kind: "unavailable" }, "remove")).toBe(REMOVE_FAILED_MESSAGE);
    expect(REMOVE_FAILED_MESSAGE).toBe("La consigne n'a pas été supprimée. Réessayez.");
  });
});

describe("relecture et focus (#445)", () => {
  it("garde la saisie d'une consigne supprimée ailleurs en en faisant une nouvelle", () => {
    const editing = { kind: "edit", id: "gone", original: "ancien" } as const;
    expect(reconcileGuidelineMode(editing, two, "brouillon")).toEqual({
      mode: { kind: "add" },
      orphaned: true,
      changed: false,
    });
    const known = { kind: "edit", id: "g2", original: "Commits en français" } as const;
    expect(reconcileGuidelineMode(known, two, "autre")).toEqual({
      mode: known,
      orphaned: false,
      changed: false,
    });
  });

  it("abandonne la confirmation d'une consigne déjà supprimée", () => {
    expect(reconcileGuidelineMode({ kind: "remove", id: "gone" }, two, "")).toEqual({
      mode: { kind: "list" },
      orphaned: false,
      changed: false,
    });
  });

  it("avertit quand la consigne en cours de modification a changé ailleurs", () => {
    expect(CHANGED_GUIDELINE_MESSAGE).toBe(
      "Cette consigne a été modifiée ailleurs. Enregistrer remplacera sa nouvelle version.",
    );
    const editing = { kind: "edit", id: "g2", original: "ancien" } as const;
    const next = { kind: "edit", id: "g2", original: "Commits en français" };
    expect(reconcileGuidelineMode(editing, two, "mon texte")).toEqual({
      mode: next,
      orphaned: false,
      changed: true,
    });
    // Le nouveau texte est déjà la saisie (réponse perdue après enregistrement) : rien à signaler.
    expect(reconcileGuidelineMode(editing, two, " Commits en français ")).toEqual({
      mode: next,
      orphaned: false,
      changed: false,
    });
  });

  it("désigne la consigne voisine après une suppression", () => {
    const ids = ["a", "b", "c"];
    expect(neighborGuideline(ids, "a")).toBe("b");
    expect(neighborGuideline(ids, "b")).toBe("c");
    expect(neighborGuideline(ids, "c")).toBe("b");
    expect(neighborGuideline(["a"], "a")).toBeNull();
  });
});

describe("fermeture du bureau (#445)", () => {
  it("précise le sort des consignes", () => {
    expect(guidelinesRemovalNotice(0)).toBeNull();
    expect(guidelinesRemovalNotice(1)).toBe("Sa consigne sera supprimée avec lui.");
    expect(guidelinesRemovalNotice(2)).toBe("Ses 2 consignes seront supprimées avec lui.");
  });
});

describe("rappel dans la fiche agent (#445)", () => {
  const office = officeFixture({ id: "o1", name: "Tech", guidelines: two });

  it("reprend les consignes du bureau actuel de l'agent, dans l'ordre", () => {
    expect(agentOfficeGuidelines(agentFixture({ officeId: "o1" }), [office])).toEqual({
      title: "Consignes du bureau « Tech »",
      guidelines: two,
    });
  });

  it("n'a rien pour le CEO, son bureau ou un bureau inconnu", () => {
    expect(agentOfficeGuidelines(agentFixture({ officeId: "x" }), [office])).toBeNull();
    expect(
      agentOfficeGuidelines(agentFixture({ officeId: "o1", kind: "ceo" }), [office]),
    ).toBeNull();
    expect(
      agentOfficeGuidelines(agentFixture({ officeId: "o1" }), [{ ...office, kind: "ceo" }]),
    ).toBeNull();
  });
});
