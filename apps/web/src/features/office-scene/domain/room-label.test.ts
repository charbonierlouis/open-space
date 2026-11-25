import { describe, expect, it } from "vitest";
import { MAX_LABEL_LENGTH, roomLabelText } from "./room-label";

describe("roomLabelText", () => {
  it("garde un nom court tel quel, sans espaces superflus", () => {
    expect(roomLabelText("  Marketing ")).toBe("Marketing");
  });

  it("coupe un nom trop long avec une ellipse, sans dépasser MAX_LABEL_LENGTH", () => {
    const text = roomLabelText("x".repeat(100));
    expect([...text]).toHaveLength(MAX_LABEL_LENGTH);
    expect(text.endsWith("…")).toBe(true);
  });

  it("ne coupe pas un caractère composé de deux unités UTF-16 (emoji)", () => {
    const text = roomLabelText("🚀".repeat(100));
    expect([...text].slice(0, -1).every((c) => c === "🚀")).toBe(true);
  });
});
