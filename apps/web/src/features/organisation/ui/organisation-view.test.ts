import { describe, expect, it } from "vitest";
import { MAX_OFFICE_SEATS, MIN_OFFICE_SEATS } from "@open-space/shared/domain";
import {
  DEFAULT_FORM,
  UNAVAILABLE_TITLE,
  describeOpenFailure,
  draftFromForm,
  focusedOfficeSummary,
  headcountLabel,
  slotLabel,
  slotAfterOpen,
  refusedSlot,
  SLOT_UNAVAILABLE_MESSAGE,
} from "./organisation-view";

describe("draftFromForm", () => {
  it("convertit les places saisies en nombre", () => {
    expect(draftFromForm({ name: "A", workingDirectory: "a", seats: "4" })).toEqual({
      name: "A",
      workingDirectory: "a",
      seats: 4,
    });
  });

  it("laisse NaN une saisie vide ou illisible (le domaine la refusera)", () => {
    expect(draftFromForm({ ...DEFAULT_FORM, seats: "" }).seats).toBeNaN();
    expect(draftFromForm({ ...DEFAULT_FORM, seats: "  " }).seats).toBeNaN();
    expect(draftFromForm({ ...DEFAULT_FORM, seats: "abc" }).seats).toBeNaN();
    expect(draftFromForm({ ...DEFAULT_FORM, seats: "4.5" }).seats).toBe(4.5);
  });

  it("propose un formulaire vide avec un nombre de places valide", () => {
    expect(DEFAULT_FORM.name).toBe("");
    expect(DEFAULT_FORM.workingDirectory).toBe("");
    const seats = Number(DEFAULT_FORM.seats);
    expect(seats).toBeGreaterThanOrEqual(MIN_OFFICE_SEATS);
    expect(seats).toBeLessThanOrEqual(MAX_OFFICE_SEATS);
  });
});

describe("headcountLabel", () => {
  it("accorde agent(s) et poste(s)", () => {
    expect(headcountLabel(0, 3)).toBe("0 agent · 3 postes");
    expect(headcountLabel(1, 4)).toBe("1 agent · 4 postes");
    expect(headcountLabel(2, 6)).toBe("2 agents · 6 postes");
  });
});

describe("describeOpenFailure", () => {
  it("affiche les erreurs de validation sous chaque champ", () => {
    expect(
      describeOpenFailure({ kind: "invalid", errors: { name: "Nom requis.", seats: "3 à 6." } }),
    ).toEqual({ fields: { name: "Nom requis.", seats: "3 à 6." }, form: null });
  });

  it("rattache l'erreur de l'API à son champ quand il est connu", () => {
    expect(
      describeOpenFailure({
        kind: "rejected",
        code: "invalid",
        message: "Dossier refusé.",
        field: "workingDirectory",
      }),
    ).toEqual({ fields: { workingDirectory: "Dossier refusé." }, form: null });
  });

  it("affiche en tête de formulaire l'erreur de l'API sans champ connu", () => {
    expect(
      describeOpenFailure({ kind: "rejected", code: "office_full", message: "Bureau plein." }),
    ).toEqual({
      fields: {},
      form: "Bureau plein.",
    });
    expect(
      describeOpenFailure({ kind: "rejected", code: "invalid", message: "X.", field: "autre" }),
    ).toEqual({
      fields: {},
      form: "X.",
    });
  });

  it("explique l'indisponibilité, en précisant que le bureau a peut-être été créé", () => {
    const view = describeOpenFailure({ kind: "unavailable" });
    expect(view.fields).toEqual({});
    expect(view.form).toContain(UNAVAILABLE_TITLE);
    expect(view.form).toMatch(/peut-être été créé/);
  });

  it("explique que les données ne sont pas prêtes, sans prétendre que le bureau a été créé", () => {
    const view = describeOpenFailure({ kind: "not_ready" });
    expect(view.fields).toEqual({});
    expect(view.form).toBe("Données indisponibles : réessayez quand la liste est chargée.");
    expect(view.form).not.toMatch(/peut-être/);
  });

  it("nomme le message de repli « Données indisponibles »", () => {
    expect(UNAVAILABLE_TITLE).toBe("Données indisponibles");
  });
});

describe("focusedOfficeSummary (pilule du bureau ciblé)", () => {
  it("indique le nom et les postes occupés", () => {
    expect(focusedOfficeSummary("Studio Web", 3, 6)).toBe("Studio Web · 3/6 postes");
  });

  it("accorde « poste » au singulier", () => {
    expect(focusedOfficeSummary("Solo", 0, 1)).toBe("Solo · 0/1 poste");
  });
});

describe("emplacement présélectionné (« Nouvelle pièce ici », #43)", () => {
  it("draftFromForm ajoute l'emplacement choisi au brouillon", () => {
    expect(
      draftFromForm({ name: "A", workingDirectory: "a", seats: "4" }, { x: 2, y: -1 }),
    ).toEqual({ name: "A", workingDirectory: "a", seats: 4, slot: { x: 2, y: -1 } });
  });

  it("sans emplacement, le brouillon n'a pas de clé slot (premier emplacement libre)", () => {
    expect("slot" in draftFromForm(DEFAULT_FORM)).toBe(false);
    expect("slot" in draftFromForm(DEFAULT_FORM, null)).toBe(false);
  });

  it("slotLabel affiche « Emplacement : x, y »", () => {
    expect(slotLabel({ x: 2, y: -1 })).toBe("Emplacement : 2, -1");
    expect(slotLabel({ x: 0, y: 0 })).toBe("Emplacement : 0, 0");
  });

  it("un emplacement hors bornes (invalid, champ slot) affiche le message du serveur en général", () => {
    const message = "L'emplacement doit avoir des coordonnées entières de -50 à 50.";
    expect(
      describeOpenFailure({ kind: "rejected", code: "invalid", message, field: "slot" }),
    ).toEqual({ fields: {}, form: message });
  });

  it("un emplacement pris ou non voisin (messages réels du serveur) affiche le message dédié", () => {
    for (const [code, message] of [
      ["slot_taken", "Cet emplacement est déjà occupé par un autre bureau."],
      ["slot_not_adjacent", "Le nouveau bureau doit partager un côté avec un bureau existant."],
    ] as const) {
      expect(describeOpenFailure({ kind: "rejected", code, message })).toEqual({
        fields: {},
        form: SLOT_UNAVAILABLE_MESSAGE,
      });
    }
  });

  it("slotLabel indique « (le plus proche) » pour un emplacement proposé", () => {
    expect(slotLabel({ x: 1, y: -2 }, { nearest: true })).toBe(
      "Emplacement : 1, -2 (le plus proche)",
    );
  });
});

describe("refus d'emplacement : le serveur choisira (#43)", () => {
  const slot = { x: 2, y: -1 };
  const refusal = (code: string) =>
    ({ kind: "rejected", code, message: "Message du serveur." }) as const;

  it("le message dit qu'un emplacement libre le plus proche est proposé, à valider", () => {
    expect(SLOT_UNAVAILABLE_MESSAGE).toBe(
      "Cet emplacement n'est plus disponible. L'emplacement libre le plus proche est proposé : validez à nouveau.",
    );
  });

  it("refusedSlot rend l'emplacement refusé (pris, non voisin), sinon null", () => {
    for (const code of ["slot_taken", "slot_not_adjacent"]) {
      expect(refusedSlot(slot, { ok: false, error: refusal(code) })).toBe(slot);
    }
    expect(refusedSlot(slot, { ok: false, error: refusal("office_full") })).toBeNull();
    expect(refusedSlot(slot, { ok: false, error: { kind: "unavailable" } })).toBeNull();
    expect(refusedSlot(slot, { ok: true, value: {} })).toBeNull();
    expect(refusedSlot(null, { ok: false, error: refusal("slot_taken") })).toBeNull();
  });

  it("slot_taken et slot_not_adjacent s'affichent avec ce message, en message général", () => {
    for (const code of ["slot_taken", "slot_not_adjacent"]) {
      expect(describeOpenFailure(refusal(code))).toEqual({
        fields: {},
        form: SLOT_UNAVAILABLE_MESSAGE,
      });
    }
  });

  it("un autre refus garde le message du serveur", () => {
    expect(describeOpenFailure(refusal("office_full"))).toEqual({
      fields: {},
      form: "Message du serveur.",
    });
  });

  it("l'emplacement est retiré après un refus d'emplacement et après une création réussie", () => {
    for (const code of ["slot_taken", "slot_not_adjacent"]) {
      expect(slotAfterOpen(slot, { ok: false, error: refusal(code) })).toBeNull();
    }
    expect(slotAfterOpen(slot, { ok: true, value: {} })).toBeNull();
  });

  it("l'emplacement est gardé après une autre erreur (nom vide, serveur indisponible…)", () => {
    expect(slotAfterOpen(slot, { ok: false, error: { kind: "invalid", errors: {} } })).toBe(slot);
    expect(slotAfterOpen(slot, { ok: false, error: { kind: "unavailable" } })).toBe(slot);
    expect(slotAfterOpen(slot, { ok: false, error: refusal("office_full") })).toBe(slot);
  });

  it("sans emplacement présélectionné, il n'y en a toujours pas", () => {
    expect(slotAfterOpen(null, { ok: true, value: {} })).toBeNull();
  });
});
