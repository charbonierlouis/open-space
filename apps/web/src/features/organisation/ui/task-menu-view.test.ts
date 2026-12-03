import { describe, expect, it } from "vitest";
import { menuItems } from "./task-menu-view";

const none = {
  assign: false,
  unassign: false,
  viewResult: false,
  retry: false,
  reset: false,
  edit: false,
  remove: false,
  useWorkflow: false,
  viewWorkflow: false,
};

describe("menuItems : le menu « plus d'actions » d'une carte", () => {
  it("Backlog et À faire : modifier puis supprimer", () => {
    expect(menuItems({ ...none, edit: true, remove: true })).toEqual([
      { key: "edit", label: "Modifier le titre ou la description", danger: false },
      { key: "remove", label: "Supprimer la tâche…", danger: true },
    ]);
  });

  it("En cours : seulement « Remettre à faire… » (sortie de secours)", () => {
    expect(menuItems({ ...none, reset: true })).toEqual([
      { key: "reset", label: "Remettre à faire…", danger: false },
    ]);
  });

  it("À valider et Terminé : supprimer", () => {
    expect(menuItems({ ...none, remove: true }).map((item) => item.key)).toEqual(["remove"]);
  });

  it("aucune action : pas de menu", () => {
    expect(menuItems(none)).toEqual([]);
  });
});
