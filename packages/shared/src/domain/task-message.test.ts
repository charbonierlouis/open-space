import { describe, expect, it } from "vitest";
import {
  MAX_PENDING_TASK_MESSAGES,
  MAX_TASK_MESSAGE_LENGTH,
  MIN_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
  TASK_MESSAGE_ID_PATTERN,
  TASK_MESSAGE_PROTOCOL_VERSION,
} from ".";

describe("message à un agent en tâche (#420) : vocabulaire partagé", () => {
  it("est un ajout négocié : la plage de compatibilité ne se resserre pas", () => {
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(TASK_MESSAGE_PROTOCOL_VERSION);
    expect(MIN_PROTOCOL_VERSION).toBeLessThan(TASK_MESSAGE_PROTOCOL_VERSION);
  });

  it("borne le texte et le nombre de messages non lus", () => {
    expect(MAX_TASK_MESSAGE_LENGTH).toBe(500);
    expect(MAX_PENDING_TASK_MESSAGES).toBe(5);
  });

  it("accepte un UUID comme identifiant, jamais un texte libre", () => {
    expect(TASK_MESSAGE_ID_PATTERN.test("0b0a4c1e-7f0e-4b51-9f0c-0d8d8a1c2b3d")).toBe(true);
    expect(TASK_MESSAGE_ID_PATTERN.test("")).toBe(false);
    expect(TASK_MESSAGE_ID_PATTERN.test("a b")).toBe(false);
  });
});
