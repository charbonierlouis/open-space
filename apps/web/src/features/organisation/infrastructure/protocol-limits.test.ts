import { MAX_EVENT_TEXT_LENGTH } from "@open-space/shared/contracts";
import { describe, expect, it } from "vitest";
import { MAX_TASK_RESULT_LENGTH } from "../domain/task";

describe("plafonds alignés sur le protocole", () => {
  it("le plafond du résultat d'une tâche égale celui des textes d'événement du bridge", () => {
    expect(MAX_TASK_RESULT_LENGTH).toBe(MAX_EVENT_TEXT_LENGTH);
  });
});
