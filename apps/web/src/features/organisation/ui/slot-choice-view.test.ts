import { describe, expect, it } from "vitest";
import { relativeSlotLabel, slotChoices } from "./slot-choice-view";

const studio = { slot: { x: 0, y: 0 }, name: "Studio" };

describe("relativeSlotLabel : où se trouve l'emplacement par rapport aux pièces voisines", () => {
  it("dit « à droite de » quand la voisine est à x - 1", () => {
    expect(relativeSlotLabel({ x: 1, y: 0 }, [studio])).toBe("à droite de « Studio »");
  });

  it("dit « à gauche de » quand la voisine est à x + 1", () => {
    expect(relativeSlotLabel({ x: -1, y: 0 }, [studio])).toBe("à gauche de « Studio »");
  });

  it("dit « derrière » quand la voisine est à y + 1 (plus près de l'écran)", () => {
    expect(relativeSlotLabel({ x: 0, y: -1 }, [studio])).toBe("derrière « Studio »");
  });

  it("dit « devant » quand la voisine est à y - 1", () => {
    expect(relativeSlotLabel({ x: 0, y: 1 }, [studio])).toBe("devant « Studio »");
  });

  it("énumère toutes les voisines (derrière, à gauche, à droite, devant) reliées par « et »", () => {
    const rooms = [studio, { slot: { x: 1, y: 1 }, name: "Data" }];
    expect(relativeSlotLabel({ x: 1, y: 0 }, rooms)).toBe(
      "derrière « Data » et à droite de « Studio »",
    );
  });

  it("sépare trois voisines par des virgules puis « et »", () => {
    const rooms = [
      { slot: { x: 0, y: 0 }, name: "A" },
      { slot: { x: 2, y: 0 }, name: "B" },
      { slot: { x: 1, y: 1 }, name: "C" },
    ];
    expect(relativeSlotLabel({ x: 1, y: 0 }, rooms)).toBe(
      "derrière « C », à gauche de « B » et à droite de « A »",
    );
  });

  it("range les quatre côtés : derrière, à gauche de, à droite de, devant", () => {
    // Emplacement (1, 0) entouré : (1, 1) est plus près de l'écran, donc la pièce est derrière elle.
    const rooms = [
      { slot: { x: 1, y: -1 }, name: "N" },
      { slot: { x: 0, y: 0 }, name: "O" },
      { slot: { x: 2, y: 0 }, name: "E" },
      { slot: { x: 1, y: 1 }, name: "S" },
    ];
    expect(relativeSlotLabel({ x: 1, y: 0 }, rooms)).toBe(
      "derrière « S », à gauche de « E », à droite de « O » et devant « N »",
    );
  });

  it("ignore les pièces diagonales ou éloignées", () => {
    const rooms = [studio, { slot: { x: 5, y: 5 }, name: "Loin" }];
    expect(relativeSlotLabel({ x: 1, y: 0 }, rooms)).toBe("à droite de « Studio »");
  });

  it("n'a pas de voisine à nommer : emplacement isolé", () => {
    expect(relativeSlotLabel({ x: 3, y: 3 }, [studio])).toBe("sans pièce voisine");
  });

  it("propose le premier emplacement quand l'étage est vide", () => {
    expect(relativeSlotLabel({ x: 0, y: 0 }, [])).toBe("premier emplacement de l'étage");
  });
});

describe("slotChoices : la liste équivalente au plan", () => {
  it("garde l'ordre des emplacements libres et ajoute un libellé à chacun", () => {
    const choices = slotChoices(
      [
        { x: 0, y: -1 },
        { x: 1, y: 0 },
      ],
      [studio],
    );
    expect(choices).toEqual([
      { slot: { x: 0, y: -1 }, label: "derrière « Studio »" },
      { slot: { x: 1, y: 0 }, label: "à droite de « Studio »" },
    ]);
  });
});
