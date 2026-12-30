import { MAX_TASK_MESSAGE_LENGTH } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { checkTaskMessage } from "./task-message";

describe("checkTaskMessage", () => {
  it("rogne le texte d'un message valide", () => {
    expect(checkTaskMessage("  Utilise le bleu \n")).toEqual({
      kind: "valid",
      text: "Utilise le bleu",
    });
  });

  it("un message vide ou fait d'espaces n'est pas envoyable", () => {
    expect(checkTaskMessage(" \n ")).toEqual({ kind: "empty" });
  });

  it("accepte la longueur maximale, espaces autour non comptés", () => {
    const text = "a".repeat(MAX_TASK_MESSAGE_LENGTH);
    expect(checkTaskMessage(` ${text} `)).toEqual({ kind: "valid", text });
  });

  it("refuse un texte trop long sans le couper et dit de combien", () => {
    expect(checkTaskMessage("a".repeat(MAX_TASK_MESSAGE_LENGTH + 34))).toEqual({
      kind: "too_long",
      length: MAX_TASK_MESSAGE_LENGTH + 34,
      excess: 34,
    });
  });
});
