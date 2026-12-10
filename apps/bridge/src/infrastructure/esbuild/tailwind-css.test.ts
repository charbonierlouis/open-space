import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  classCandidates,
  isWithin,
  MAX_CLASS_CANDIDATES,
  MAX_TAILWIND_CSS_BYTES,
  TailwindOutputTooLarge,
  tailwindCssFor,
} from "./tailwind-css";

describe("classCandidates", () => {
  it("mots distincts séparés par espaces et guillemets", () => {
    expect(classCandidates(`<div className="p-4 text-lg p-4" id='x'>`)).toEqual(
      expect.arrayContaining(["p-4", "text-lg"]),
    );
    expect(classCandidates("p-4 p-4 p-4").filter((c) => c === "p-4")).toHaveLength(1);
  });

  it("au plus MAX_CLASS_CANDIDATES mots, une source de 1 Mio n'y change rien", () => {
    const source = Array.from({ length: 200_000 }, (_, i) => `w-${i}`).join(" ");
    expect(source.length).toBeGreaterThan(1_000_000);
    expect(classCandidates(source)).toHaveLength(MAX_CLASS_CANDIDATES);
  });

  it("ignore les mots trop longs pour être une classe", () => {
    expect(classCandidates(`${"a".repeat(150)} p-4`)).toEqual(["p-4"]);
  });
});

describe("tailwindCssFor", () => {
  it("génère les classes utilisées", async () => {
    expect(await tailwindCssFor(`<i className="p-4" />`)).toContain(".p-4");
  }, 30_000);

  it("refuse une feuille de plus de MAX_TAILWIND_CSS_BYTES", async () => {
    const source = Array.from(
      { length: MAX_CLASS_CANDIDATES },
      (_, i) => `content-['${String(i).padStart(4, "0")}${"x".repeat(80)}']`,
    ).join(" ");
    await expect(tailwindCssFor(source)).rejects.toBeInstanceOf(TailwindOutputTooLarge);
    expect(MAX_TAILWIND_CSS_BYTES).toBeLessThanOrEqual(512 * 1024);
  }, 30_000);

  it("une source de 1 Mio reste rapide (candidats plafonnés)", async () => {
    const source = Array.from({ length: 150_000 }, (_, i) => `p-${i} `)
      .join("")
      .padEnd(1_048_576, "x ");
    const start = performance.now();
    await tailwindCssFor(source).catch(() => undefined);
    expect(performance.now() - start).toBeLessThan(1_500);
  }, 30_000);
});

describe("isWithin", () => {
  it("dans le dossier ou égal", () => {
    expect(isWithin("/a/b", "/a/b/c.css", path.posix)).toBe(true);
    expect(isWithin("/a/b", "/a/b", path.posix)).toBe(true);
  });

  it("hors du dossier", () => {
    expect(isWithin("/a/b", "/a/c.css", path.posix)).toBe(false);
    expect(isWithin("/a/b", "/a/b/../c.css", path.posix)).toBe(false);
  });

  it("Windows : un autre lecteur est hors du dossier", () => {
    expect(isWithin("C:\\a\\b", "D:\\a\\b\\c.css", path.win32)).toBe(false);
    expect(isWithin("C:\\a\\b", "C:\\a\\b\\c.css", path.win32)).toBe(true);
  });
});
