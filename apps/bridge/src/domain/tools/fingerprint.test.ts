import { describe, expect, it } from "vitest";
import { canonicalForm, shortFingerprint, type ResolvedTool } from "./fingerprint";

const plugin = (realPath: string): ResolvedTool => ({ kind: "plugin", realPath });

describe("canonicalForm", () => {
  it("est stable pour un même plugin résolu", () => {
    expect(canonicalForm(plugin("/p/a"))).toBe(canonicalForm(plugin("/p/a")));
  });

  it("distingue le chemin réel du plugin", () => {
    expect(canonicalForm(plugin("/p/a"))).not.toBe(canonicalForm(plugin("/p/b")));
  });
});

describe("shortFingerprint", () => {
  it("garde 12 caractères pour l'affichage", () => {
    expect(shortFingerprint("0123456789abcdef0123")).toBe("0123456789ab");
  });
});
