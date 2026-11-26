import { describe, expect, it } from "vitest";
import { AMBIANCE_STYLES } from "@/features/office-scene/domain/ambiance-furniture";
import { AMBIANCE_OPTIONS } from "@/features/organisation/ui/office-options-view";

/**
 * Les contextes ne s'importent pas : la fenêtre « Construire une pièce » garde ses propres
 * couleurs de vignette. Ce test de composition garantit qu'elles restent celles de la scène.
 */
describe("couleurs des ambiances : vignettes de la fenêtre et scène", () => {
  it("le sol et le mur de chaque vignette sont ceux de la scène", () => {
    for (const option of AMBIANCE_OPTIONS) {
      const style = AMBIANCE_STYLES[option.id];
      expect(option.floor).toBe(style.floor.colors[0]);
      expect(option.wall).toBe(style.wallColor);
    }
  });
});
