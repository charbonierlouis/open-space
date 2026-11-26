import { describe, expect, it } from "vitest";
import { normalizeWorkingDirectory } from "./working-directory";

const valid = (raw: string) => {
  const result = normalizeWorkingDirectory(raw);
  if (!result.ok) throw new Error(`refusé : ${result.error.message}`);
  return result.value;
};

describe("normalizeWorkingDirectory", () => {
  it("accepte un sous-dossier simple", () => {
    expect(valid("open-space")).toBe("open-space");
  });

  it("normalise les segments vides, les points et les barres finales", () => {
    expect(valid("./a//b/")).toBe("a/b");
    expect(valid("a/./b")).toBe("a/b");
  });

  it("rogne chaque segment : les espaces autour d'un nom ne font pas partie du projet", () => {
    expect(valid("  mon-projet")).toBe("mon-projet");
    expect(valid(" a / b ")).toBe("a/b");
    expect(valid("a/ .git2 /b")).toBe("a/.git2/b");
  });

  it("refuse un .git ou un .. entouré d'espaces", () => {
    expect(normalizeWorkingDirectory("a/ .git ").ok).toBe(false);
    expect(normalizeWorkingDirectory(" .. /a").ok).toBe(false);
  });

  it.each([
    ["vide", ""],
    ["seulement des points", "./."],
    ["seulement des barres", "///"],
    ["seulement des espaces", "   "],
    ["espaces insécables", "\u00a0\u00a0"],
    ["des espaces entre des barres", " / / "],
  ])("refuse un chemin sans segment (%s)", (_name, raw) => {
    const result = normalizeWorkingDirectory(raw);
    expect(result).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "workingDirectory" },
    });
  });

  it.each([
    ["absolu POSIX", "/etc"],
    ["home", "~/x"],
    ["lecteur Windows", "C:/x"],
    ["lecteur Windows minuscule", "c:x"],
    ["antislash", "a\\b"],
    ["retour en arrière", "../x"],
    ["retour en arrière au milieu", "a/../b"],
    ["dossier .git", ".git/hooks"],
    [".git en majuscules", "a/.GIT"],
    ["caractère nul", "a\u0000b"],
    ["retour chariot", "a\nb"],
    ["DEL", "a\u007fb"],
  ])("refuse %s", (_name, raw) => {
    expect(normalizeWorkingDirectory(raw)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "workingDirectory" },
    });
  });

  it("accepte .gitignore ou un point dans un nom (seul le segment .git est refusé)", () => {
    expect(valid(".gitignore")).toBe(".gitignore");
    expect(valid("a.b/c..d")).toBe("a.b/c..d");
  });

  it("refuse plus de 255 caractères, accepte exactement 255", () => {
    expect(valid("a".repeat(255))).toHaveLength(255);
    expect(normalizeWorkingDirectory("a".repeat(256)).ok).toBe(false);
  });
});

describe("vocabulaire : « projet » et non « dossier de travail » (#44)", () => {
  it("nomme le projet dans les messages de refus", () => {
    for (const raw of ["/tmp", "../x", "a\\b", ".git/hooks", "", "   ", "a\u0001b"]) {
      const result = normalizeWorkingDirectory(raw);
      if (result.ok) throw new Error(`refus attendu pour ${raw}`);
      expect(result.error.message).toMatch(/^Le projet /);
      expect(result.error.message).not.toMatch(/dossier de travail/);
    }
  });
});
