import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveWorkingDirectory } from "./workspace";

let base: string;
let root: string;
let outside: string;

beforeEach(() => {
  base = realpathSync(mkdtempSync(path.join(tmpdir(), "os-ws-")));
  root = path.join(base, "racine");
  outside = path.join(base, "dehors");
  mkdirSync(path.join(root, "projet", "sous"), { recursive: true });
  mkdirSync(outside);
  writeFileSync(path.join(root, "fichier.txt"), "x");
});

afterEach(() => rmSync(base, { recursive: true, force: true }));

function expectDenied(workingDirectory: string): void {
  const result = resolveWorkingDirectory(root, workingDirectory);
  expect(result.ok).toBe(false);
  if (!result.ok) {
    // Le message de refus ne doit contenir aucun chemin (ni racine, ni cible, ni demandé).
    expect(result.message).not.toContain(base);
    expect(result.message).not.toContain(workingDirectory === "" ? "\0" : workingDirectory);
    expect(result.message).not.toContain("/");
  }
}

describe("resolveWorkingDirectory", () => {
  it("accepte la racine elle-même", () => {
    expect(resolveWorkingDirectory(root, ".")).toEqual({ ok: true, path: root });
    expect(resolveWorkingDirectory(root, "")).toEqual({ ok: true, path: root });
  });

  it("accepte un sous-dossier relatif et renvoie son chemin réel", () => {
    expect(resolveWorkingDirectory(root, "projet/sous")).toEqual({
      ok: true,
      path: path.join(root, "projet", "sous"),
    });
  });

  it("accepte un chemin absolu situé sous la racine", () => {
    const abs = path.join(root, "projet");
    expect(resolveWorkingDirectory(root, abs)).toEqual({ ok: true, path: abs });
  });

  it("accepte un `..` qui reste dans la racine", () => {
    expect(resolveWorkingDirectory(root, "projet/sous/../..")).toEqual({
      ok: true,
      path: root,
    });
  });

  it("refuse `..` qui sort de la racine", () => {
    expectDenied("..");
    expectDenied("../dehors");
    expectDenied("projet/../../dehors");
  });

  it("refuse un chemin absolu hors racine", () => {
    expectDenied(outside);
    expectDenied("/etc");
  });

  it("refuse un dossier frère dont le nom commence comme la racine", () => {
    mkdirSync(path.join(base, "racine-evil"));
    expectDenied("../racine-evil");
  });

  it("refuse un lien symbolique sortant de la racine", () => {
    symlinkSync(outside, path.join(root, "evasion"));
    expectDenied("evasion");
    expectDenied("evasion/.");
  });

  it("accepte un lien symbolique qui reste dans la racine", () => {
    symlinkSync(path.join(root, "projet"), path.join(root, "raccourci"));
    expect(resolveWorkingDirectory(root, "raccourci")).toEqual({
      ok: true,
      path: path.join(root, "projet"),
    });
  });

  it("refuse un fichier au lieu d'un dossier", () => {
    expectDenied("fichier.txt");
  });

  it("refuse un chemin inexistant", () => {
    expectDenied("absent");
    expectDenied("projet/absent/profond");
  });

  it("refuse un octet nul", () => {
    expectDenied("projet\0/../../dehors");
  });

  it("refuse si la racine elle-même n'existe pas", () => {
    expect(resolveWorkingDirectory(path.join(base, "nulle-part"), ".").ok).toBe(false);
  });
});
