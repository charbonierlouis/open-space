import { describe, expect, it } from "vitest";
import {
  describeActionFailure,
  officeErrorMessage,
  routeActionFailure,
} from "./office-errors-view";

describe("officeErrorMessage : erreurs de l'API en français clair", () => {
  it("explique un emplacement pris", () => {
    const message = officeErrorMessage("slot_taken", "Message du serveur.");
    expect(message).toMatch(/pris/);
    expect(message).not.toContain("slot_taken");
    expect(message).not.toBe("Message du serveur.");
  });

  it("explique un emplacement non relié à l'étage", () => {
    const message = officeErrorMessage("slot_not_adjacent", "Message du serveur.");
    expect(message).toMatch(/relié|touche/);
    expect(message).not.toBe("Message du serveur.");
  });

  it("explique un étage plein, un bureau non vide et un bureau disparu", () => {
    expect(officeErrorMessage("floor_full", "x")).toMatch(/étage est plein/);
    expect(officeErrorMessage("office_not_empty", "x")).toMatch(/pas vide/);
    expect(officeErrorMessage("not_found", "x")).toMatch(/n'existe plus/);
  });

  it("emploie « projet » plutôt que « dossier de travail »", () => {
    expect(officeErrorMessage("task_in_progress", "x")).toMatch(/projet/);
    expect(officeErrorMessage("task_in_progress", "x")).not.toMatch(/dossier de travail/);
  });

  it("garde le message de l'API pour un code inconnu", () => {
    expect(officeErrorMessage("office_full", "Bureau plein.")).toBe("Bureau plein.");
  });
});

describe("describeActionFailure : message d'une action sur un bureau", () => {
  it("rassemble les erreurs de validation", () => {
    expect(describeActionFailure({ kind: "invalid", errors: { name: "Nom requis." } })).toBe(
      "Nom requis.",
    );
  });

  it("traduit un refus de l'API", () => {
    expect(
      describeActionFailure({ kind: "rejected", code: "office_not_empty", message: "brut" }),
    ).toMatch(/pas vide/);
  });

  it("dit que l'action a peut-être abouti quand le serveur ne répond pas", () => {
    expect(describeActionFailure({ kind: "unavailable" })).toMatch(/peut-être/);
  });

  it("dit que les données ne sont pas prêtes", () => {
    expect(describeActionFailure({ kind: "not_ready" })).toMatch(/Données indisponibles/);
  });
});

describe("routeActionFailure : où afficher l'échec d'une action sur un bureau", () => {
  it("carte toujours là : le message reste dans la carte, rien à signaler à la fenêtre", () => {
    expect(routeActionFailure({ cardMounted: true, message: "Refusé." })).toEqual({
      inCard: "Refusé.",
      inWindow: null,
      vanished: false,
    });
  });

  it("carte disparue (bureau fermé dans un autre onglet) : message dans la fenêtre, focus à rendre", () => {
    expect(routeActionFailure({ cardMounted: false, message: "Ce bureau n'existe plus." })).toEqual(
      { inCard: null, inWindow: "Ce bureau n'existe plus.", vanished: true },
    );
  });
});
