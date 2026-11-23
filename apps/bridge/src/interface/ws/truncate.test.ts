import { MAX_EVENT_TEXT_LENGTH } from "@open-space/shared/contracts";
import { describe, expect, it } from "vitest";
import { truncate, truncateDeep } from "./truncate";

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

describe("truncate : coupe les chaînes", () => {
  it("coupe à la limite donnée, ou laisse la chaîne intacte", () => {
    expect(truncate("abcdef", 3)).toEqual({ value: "abc", truncated: true });
    expect(truncate("ab", 3)).toEqual({ value: "ab", truncated: false });
  });

  it("utilise MAX_EVENT_TEXT_LENGTH par défaut", () => {
    const result = truncate("x".repeat(MAX_EVENT_TEXT_LENGTH + 500));
    expect(result.truncated).toBe(true);
    expect(result.value).toHaveLength(MAX_EVENT_TEXT_LENGTH);
  });
});

describe("truncateDeep", () => {
  it("coupe récursivement les chaînes d'objets et de tableaux", () => {
    expect(truncateDeep({ a: ["abcdef", 1], b: "x" }, 3)).toEqual({
      value: { a: ["abc", 1], b: "x" },
      truncated: true,
    });
  });

  it("entrée profondément imbriquée : chaînes profondes coupées, structure conservée, entrée non mutée", () => {
    const long = "y".repeat(MAX_EVENT_TEXT_LENGTH + 1);
    const input = { a: { b: [{ c: { d: [long, 42, null, true] } }], court: "ok" } };
    const result = truncateDeep(input);
    expect(result.truncated).toBe(true);
    const value = result.value as typeof input;
    expect(value.a.b[0]!.c.d[0]).toHaveLength(MAX_EVENT_TEXT_LENGTH);
    expect(value.a.b[0]!.c.d.slice(1)).toEqual([42, null, true]);
    expect(value.a.court).toBe("ok");
    expect(input.a.b[0]!.c.d[0]).toHaveLength(MAX_EVENT_TEXT_LENGTH + 1);
  });

  it("entrée courte : truncated false ; référence circulaire remplacée sans plantage", () => {
    const circular: Record<string, unknown> = { file_path: "a" };
    circular.self = circular;
    expect(truncateDeep(circular)).toEqual({
      value: { file_path: "a", self: "[circulaire]" },
      truncated: false,
    });
  });
});
