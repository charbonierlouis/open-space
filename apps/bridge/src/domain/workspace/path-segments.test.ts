import { describe, expect, it } from "vitest";
import { isInside, pathSegments } from "./path-segments";

describe("pathSegments", () => {
  it("découpe sur le séparateur et ignore les segments vides", () => {
    expect(pathSegments("/a//b/c/")).toEqual(["a", "b", "c"]);
    expect(pathSegments("/")).toEqual([]);
  });

  it("accepte un autre séparateur", () => {
    expect(pathSegments("C:\\a\\b", "\\")).toEqual(["C:", "a", "b"]);
  });
});

describe("isInside", () => {
  it("accepte la racine elle-même et ses descendants", () => {
    expect(isInside("/racine", "/racine")).toBe(true);
    expect(isInside("/racine", "/racine/projet/x.txt")).toBe(true);
  });

  it("exige la frontière de segment (/racine-evil est hors de /racine)", () => {
    expect(isInside("/racine", "/racine-evil")).toBe(false);
    expect(isInside("/racine", "/racine-evil/x")).toBe(false);
  });

  it("refuse un parent ou un autre dossier", () => {
    expect(isInside("/racine/projet", "/racine")).toBe(false);
    expect(isInside("/racine", "/autre/racine")).toBe(false);
  });

  it("tout est dans la racine du système de fichiers", () => {
    expect(isInside("/", "/a/b")).toBe(true);
  });

  it("respecte le séparateur fourni", () => {
    expect(isInside("C:\\ws", "C:\\ws\\p", "\\")).toBe(true);
    expect(isInside("C:\\ws", "C:\\ws-evil", "\\")).toBe(false);
  });
});
