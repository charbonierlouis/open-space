import { describe, expect, it } from "vitest";
import { canRequestClose, closeButtonLabel } from "./modal-close";

describe("canRequestClose (fermeture d'une fenêtre)", () => {
  it("accepte une demande de fermeture", () => {
    expect(canRequestClose({ alreadyClosing: false, blockedReason: undefined })).toBe(true);
  });

  it("ignore une demande quand la fermeture est déjà en cours", () => {
    expect(canRequestClose({ alreadyClosing: true, blockedReason: undefined })).toBe(false);
  });

  it("ignore Fermer, le fond et Échap quand la fermeture est bloquée", () => {
    expect(canRequestClose({ alreadyClosing: false, blockedReason: "Recrutement en cours…" })).toBe(
      false,
    );
  });
});

describe("closeButtonLabel", () => {
  it("« Fermer » par défaut", () => {
    expect(closeButtonLabel(undefined)).toBe("Fermer");
  });

  it("donne la raison du blocage à la place", () => {
    expect(closeButtonLabel("Recrutement en cours…")).toBe("Recrutement en cours…");
  });
});
