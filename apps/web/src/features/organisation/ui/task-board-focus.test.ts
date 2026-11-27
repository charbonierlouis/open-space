import { describe, expect, it } from "vitest";
import { planCardFocus, readyToFocus } from "./task-board-focus";

describe("planCardFocus : où va le focus après une action sur une carte", () => {
  it("colonnes : la carte reçoit le focus dans sa nouvelle colonne, sans changer d'onglet", () => {
    expect(
      planCardFocus({
        cardId: "t1",
        layout: "columns",
        currentTab: "todo",
        destination: "backlog",
      }),
    ).toEqual({ cardId: "t1", tab: null, expected: "backlog" });
  });

  it("onglets : on bascule sur l'onglet de destination pour suivre la carte", () => {
    expect(
      planCardFocus({ cardId: "t1", layout: "tabs", currentTab: "todo", destination: "backlog" }),
    ).toEqual({ cardId: "t1", tab: "backlog", expected: "backlog" });
  });

  it("onglets : la carte reste dans l'onglet courant (Relancer) : pas de bascule", () => {
    expect(
      planCardFocus({ cardId: "t1", layout: "tabs", currentTab: "todo", destination: "todo" }),
    ).toEqual({ cardId: "t1", tab: null, expected: "todo" });
  });

  it("échec de l'action : la carte garde sa place, le focus y revient", () => {
    expect(
      planCardFocus({ cardId: "t1", layout: "tabs", currentTab: "todo", destination: null }),
    ).toEqual({ cardId: "t1", tab: null, expected: null });
  });
});

describe("readyToFocus : quand consommer le focus en attente", () => {
  const cards = [
    { id: "t1", status: "backlog" as const },
    { id: "t2", status: "todo" as const },
  ];
  const pending = { cardId: "t1", tab: null, expected: "backlog" as const };

  it("prêt quand la carte est dans la colonne attendue", () => {
    expect(readyToFocus(pending, cards)).toBe("focus");
  });

  it("attend tant que la carte n'a pas rejoint la colonne attendue", () => {
    expect(readyToFocus({ ...pending, expected: "todo" }, cards)).toBe("wait");
  });

  it("sans colonne attendue : prêt dès que la carte existe", () => {
    expect(readyToFocus({ ...pending, expected: null }, cards)).toBe("focus");
  });

  it("abandonne quand la carte a disparu", () => {
    expect(readyToFocus({ ...pending, cardId: "zzz" }, cards)).toBe("drop");
  });
});
