import { describe, expect, it } from "vitest";
import { MIN_PROTOCOL_VERSION, PROTOCOL_VERSION, TASK_PAUSE_PROTOCOL_VERSION } from ".";

describe("pause d'une tâche (#422) : vocabulaire partagé", () => {
  it("est un ajout négocié : la plage de compatibilité ne se resserre pas", () => {
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(TASK_PAUSE_PROTOCOL_VERSION);
    expect(MIN_PROTOCOL_VERSION).toBeLessThan(TASK_PAUSE_PROTOCOL_VERSION);
  });
});
