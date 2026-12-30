import { describe, expect, it } from "vitest";
import {
  focusRequest,
  isNewFocusRequest,
  neighborCard,
  planCardFocus,
  planTaskFocus,
  readyToFocus,
} from "./task-board-focus";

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

describe("planTaskFocus : « Voir la tâche » depuis la discussion avec le CEO", () => {
  const tasks = [
    { id: "t1", status: "backlog" as const },
    { id: "t2", status: "todo" as const },
  ];

  it("colonnes : le focus va à la carte de la tâche, sans changer d'onglet", () => {
    expect(
      planTaskFocus({ taskId: "t2", tasks, layout: "columns", currentTab: "backlog" }),
    ).toEqual({
      cardId: "t2",
      tab: null,
      expected: "todo",
    });
  });

  it("onglets : bascule sur l'onglet de la tâche, ou reste sur le sien", () => {
    expect(planTaskFocus({ taskId: "t2", tasks, layout: "tabs", currentTab: "backlog" })).toEqual({
      cardId: "t2",
      tab: "todo",
      expected: "todo",
    });
    expect(planTaskFocus({ taskId: "t1", tasks, layout: "tabs", currentTab: "backlog" })).toEqual({
      cardId: "t1",
      tab: null,
      expected: "backlog",
    });
  });

  it("tâche inconnue (supprimée, pas encore chargée) : rien à viser", () => {
    expect(
      planTaskFocus({ taskId: "absente", tasks, layout: "tabs", currentTab: "todo" }),
    ).toBeNull();
  });
});

describe("focusRequest : un clic sur « Voir la tâche » est une demande à part entière", () => {
  it("deux clics sur la même tâche donnent deux demandes distinctes, chacune nouvelle", () => {
    const first = focusRequest("t1");
    const second = focusRequest("t1");
    expect(second.taskId).toBe("t1");
    expect(isNewFocusRequest(null, first)).toBe(true);
    expect(isNewFocusRequest(first, first)).toBe(false);
    expect(isNewFocusRequest(first, second)).toBe(true);
  });
});

describe("neighborCard : où va le focus quand sa carte disparaît (#449)", () => {
  const column = ["a", "b", "c"];

  it("la carte suivante de la colonne", () => {
    expect(neighborCard(column, "b", ["a", "c"])).toBe("c");
  });

  it("à défaut, la précédente", () => {
    expect(neighborCard(column, "c", ["a", "b"])).toBe("b");
  });

  it("saute les voisines disparues en même temps", () => {
    expect(neighborCard(column, "b", ["a"])).toBe("a");
  });

  it("rien quand la colonne est vidée", () => {
    expect(neighborCard(column, "a", [])).toBeNull();
  });
});
