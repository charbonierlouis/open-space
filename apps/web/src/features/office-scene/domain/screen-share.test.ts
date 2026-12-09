import { describe, expect, it } from "vitest";
import { SCREEN_SHARE_HEAD_CLEARANCE, SCREEN_SHARE_LABEL } from "./screen-share";

// Le placement et la priorité de l'indicateur sont testés avec les autres bulles (`agent-bubble.test.ts`).
describe("indicateur d'écran partagé", () => {
  it("affiche le picto et la phrase « Partage son écran »", () => {
    expect(SCREEN_SHARE_LABEL).toBe("🖥 Partage son écran");
  });

  it("se pose juste au-dessus de la tête de l'agent assis", () => {
    expect(SCREEN_SHARE_HEAD_CLEARANCE).toBeGreaterThan(1);
    expect(SCREEN_SHARE_HEAD_CLEARANCE).toBeLessThan(2);
  });
});
