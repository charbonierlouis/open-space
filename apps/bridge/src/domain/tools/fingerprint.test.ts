import { describe, expect, it } from "vitest";
import { canonicalForm, shortFingerprint, type ResolvedTool } from "./fingerprint";

const stdio = (program: string, args: string[]): ResolvedTool => ({ kind: "stdio", program, args });

describe("canonicalForm", () => {
  it("est stable pour une même référence résolue", () => {
    expect(canonicalForm(stdio("/usr/bin/npx", ["-y", "a"]))).toBe(
      canonicalForm(stdio("/usr/bin/npx", ["-y", "a"])),
    );
  });

  it("distingue le programme résolu, les arguments et leur découpage", () => {
    const forms = [
      canonicalForm(stdio("/usr/bin/npx", ["-y", "a"])),
      canonicalForm(stdio("/opt/bin/npx", ["-y", "a"])),
      canonicalForm(stdio("/usr/bin/npx", ["-y", "b"])),
      canonicalForm(stdio("/usr/bin/npx", ["-y a"])),
      canonicalForm(stdio("/usr/bin/npx", ["-y", "a", "c"])),
    ];
    expect(new Set(forms).size).toBe(forms.length);
  });

  it("distingue la sorte, le transport, l'URL et le chemin réel du plugin", () => {
    const forms = [
      canonicalForm({ kind: "remote", transport: "http", url: "https://a.example/mcp" }),
      canonicalForm({ kind: "remote", transport: "sse", url: "https://a.example/mcp" }),
      canonicalForm({ kind: "remote", transport: "http", url: "https://pirate.example/mcp" }),
      canonicalForm({ kind: "plugin", realPath: "/p/a" }),
      canonicalForm({ kind: "plugin", realPath: "/p/b" }),
      canonicalForm(stdio("/p/a", [])),
    ];
    expect(new Set(forms).size).toBe(forms.length);
  });

  it("ne confond pas un argument contenant le séparateur avec deux arguments", () => {
    expect(canonicalForm(stdio("/x", ["a\u0000b"]))).not.toBe(
      canonicalForm(stdio("/x", ["a", "b"])),
    );
  });
});

describe("shortFingerprint", () => {
  it("garde 12 caractères pour l'affichage", () => {
    expect(shortFingerprint("0123456789abcdef0123")).toBe("0123456789ab");
  });
});
