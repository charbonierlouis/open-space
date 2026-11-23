import { describe, expect, it } from "vitest";
import { truncate } from "./truncate";

describe("truncate", () => {
  it("ne coupe pas une paire de substitution UTF-16 (emoji)", () => {
    const text = "ab😀cd"; // 😀 occupe les unités 2 et 3
    const result = truncate(text, 3);
    expect(result).toEqual({ value: "ab", truncated: true });
    expect(result.value.endsWith("\ud83d")).toBe(false);
  });

  it("coupe normalement après un emoji complet", () => {
    expect(truncate("ab😀cd", 4)).toEqual({ value: "ab😀", truncated: true });
  });
});
