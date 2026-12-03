import { describe, expect, it } from "vitest";
import { neutralizeControlCharacters } from "./neutralize";

describe("neutralizeControlCharacters", () => {
  it("remplace contrôle, bidi et séparateurs de ligne par [U+XXXX]", () => {
    expect(neutralizeControlCharacters("a\u0007b\u202ec\u2028d\ne")).toBe(
      "a[U+0007]b[U+202E]c[U+2028]d[U+000A]e",
    );
  });

  it("keepNewlines : conserve \\n mais neutralise le reste (\\r seul compris)", () => {
    expect(neutralizeControlCharacters("a\nb\rc\u0000", { keepNewlines: true })).toBe(
      "a\nb[U+000D]c[U+0000]",
    );
  });
});
