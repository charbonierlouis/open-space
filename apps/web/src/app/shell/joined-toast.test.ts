import { describe, expect, it } from "vitest";
import { toastAfterPanelChange, type JoinedToast } from "./joined-toast";

const rose: JoinedToast = { id: "a1", message: "Rose a rejoint l'équipe" };

describe("toastAfterPanelChange : la bulle « a rejoint l'équipe » n'est affichée qu'une fois (#45)", () => {
  it("une embauche arme la bulle", () => {
    expect(toastAfterPanelChange(null, { type: "hired", toast: rose })).toEqual(rose);
  });
  it("une autre embauche remplace la bulle", () => {
    const paul = { id: "a2", message: "Paul a rejoint l'équipe" };
    expect(toastAfterPanelChange(rose, { type: "hired", toast: paul })).toEqual(paul);
  });
  it("l'ouverture d'une autre fenêtre consomme la bulle : elle ne reviendra pas à la fermeture", () => {
    expect(toastAfterPanelChange(rose, { type: "panel-opened" })).toBeNull();
  });
  it("la fin du délai l'efface", () => {
    expect(toastAfterPanelChange(rose, { type: "expired" })).toBeNull();
  });
  it("sans bulle, ouvrir une fenêtre ne change rien", () => {
    expect(toastAfterPanelChange(null, { type: "panel-opened" })).toBeNull();
  });
});
