import { describe, expect, it } from "vitest";
import { SCREEN_SHARE_HEAD_CLEARANCE } from "./screen-share";

// Le libellé et la priorité de l'indicateur sont testés avec les autres pastilles (`agent-bubble.test.ts`).
describe("indicateur d'écran partagé", () => {
  it("se pose juste au-dessus de la tête de l'agent assis", () => {
    expect(SCREEN_SHARE_HEAD_CLEARANCE).toBeGreaterThan(1);
    expect(SCREEN_SHARE_HEAD_CLEARANCE).toBeLessThan(2);
  });
});
