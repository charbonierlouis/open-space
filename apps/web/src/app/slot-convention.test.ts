import { describe, expect, it } from "vitest";
import { neighbourSlot, type Side } from "@/features/office-scene/domain/building-grid";
import { relativeSlotLabel } from "@/features/organisation/ui/slot-choice-view";

/**
 * Test de composition (les contextes ne s'importent pas) : le sens des mots de « Construire une
 * pièce » est celui de la scène. L'emplacement voisin d'une pièce par son côté nord (derrière, -Z) est
 * dit « derrière » cette pièce, celui du côté sud « devant », ouest « à gauche », est « à droite ».
 */
describe("libellés d'emplacement et grille de la scène", () => {
  const room = { slot: { x: 0, y: 0 }, name: "Studio" };

  it.each<[Side, string]>([
    ["north", "derrière « Studio »"],
    ["south", "devant « Studio »"],
    ["west", "à gauche de « Studio »"],
    ["east", "à droite de « Studio »"],
  ])("côté %s de la pièce : %s", (side, label) => {
    expect(relativeSlotLabel(neighbourSlot(room.slot, side), [room])).toBe(label);
  });
});
