import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NodeWorkspaceFileSystem } from "./node-workspace-file-system";

let base: string;
const fs = new NodeWorkspaceFileSystem();
beforeEach(() => {
  base = realpathSync(mkdtempSync(path.join(tmpdir(), "os-nodefs-")));
  mkdirSync(path.join(base, "dir"));
  writeFileSync(path.join(base, "dir", "f.txt"), "x");
  symlinkSync(path.join(base, "dir"), path.join(base, "lien"));
  symlinkSync(path.join(base, "absent"), path.join(base, "pendant"));
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

describe("NodeWorkspaceFileSystem", () => {
  it("realPath suit les liens et renvoie null si absent", () => {
    expect(fs.realPath(path.join(base, "lien"))).toBe(path.join(base, "dir"));
    expect(fs.realPath(path.join(base, "absent"))).toBeNull();
  });

  it("resolveTarget rajoute le reste d'un chemin inexistant au chemin réel de l'ancêtre", () => {
    expect(fs.resolveTarget(base, "lien/nouveau/x.txt")).toBe(
      path.join(base, "dir", "nouveau", "x.txt"),
    );
  });

  it("resolveTarget refuse un octet nul et un lien pendant", () => {
    expect(fs.resolveTarget(base, "a\0b")).toBeNull();
    expect(fs.resolveTarget(base, "pendant/x")).toBeNull();
  });

  it("isDirectory distingue dossier, fichier et absent", () => {
    expect(fs.isDirectory(path.join(base, "dir"))).toBe(true);
    expect(fs.isDirectory(path.join(base, "dir", "f.txt"))).toBe(false);
    expect(fs.isDirectory(path.join(base, "absent"))).toBe(false);
  });

  it("ensureDirectory crée les parents et lève en cas d'échec", () => {
    const target = path.join(base, "a", "b");
    fs.ensureDirectory(target);
    expect(fs.isDirectory(target)).toBe(true);
    expect(() => fs.ensureDirectory(path.join(base, "dir", "f.txt", "x"))).toThrow();
  });

  describe("listEntries", () => {
    const byName = (entries: ReturnType<typeof fs.listEntries>) =>
      Object.fromEntries((entries?.entries ?? []).map((e) => [e.name, e]));

    it("décrit dossiers, fichiers et liens sans résoudre ces derniers", () => {
      const root = path.join(base, "racine");
      mkdirSync(path.join(root, "projet", "src"), { recursive: true });
      mkdirSync(path.join(root, ".cache"));
      writeFileSync(path.join(root, "notes.txt"), "x");
      symlinkSync(path.join(root, "projet"), path.join(root, "interne"));
      symlinkSync(path.join(root, "absent"), path.join(root, "pendant"));

      const result = fs.listEntries(root, 100);

      expect(result?.complete).toBe(true);
      expect(byName(result)).toEqual({
        projet: { kind: "directory", name: "projet" },
        ".cache": { kind: "directory", name: ".cache" },
        "notes.txt": { kind: "other", name: "notes.txt" },
        interne: { kind: "link", name: "interne" },
        pendant: { kind: "link", name: "pendant" },
      });
    });

    it("resolveLink donne la cible réelle et sa nature, pendant si impossible", () => {
      const outside = path.join(base, "dehors");
      mkdirSync(outside);
      const root = path.join(base, "racine");
      mkdirSync(path.join(root, "projet"), { recursive: true });
      writeFileSync(path.join(root, "notes.txt"), "x");
      symlinkSync(path.join(root, "projet"), path.join(root, "interne"));
      symlinkSync(outside, path.join(root, "externe"));
      symlinkSync(path.join(root, "absent"), path.join(root, "pendant"));
      symlinkSync(path.join(root, "notes.txt"), path.join(root, "vers-fichier"));

      expect(fs.resolveLink(root, "interne")).toEqual({
        realPath: path.join(root, "projet"),
        targetIsDirectory: true,
      });
      expect(fs.resolveLink(root, "externe")).toEqual({
        realPath: outside,
        targetIsDirectory: true,
      });
      expect(fs.resolveLink(root, "pendant")).toEqual({ realPath: null, targetIsDirectory: false });
      expect(fs.resolveLink(root, "vers-fichier")).toEqual({
        realPath: path.join(root, "notes.txt"),
        targetIsDirectory: false,
      });
    });

    it("n'est pas récursif", () => {
      const names = fs.listEntries(base, 100)?.entries.map((e) => e.name) ?? [];
      expect(names).not.toContain("f.txt");
      expect(names).toContain("dir");
    });

    it("lit au plus `limit` entrées et signale une lecture incomplète", () => {
      const root = path.join(base, "beaucoup");
      mkdirSync(root);
      for (let i = 0; i < 5; i++) mkdirSync(path.join(root, `d${i}`));
      const partial = fs.listEntries(root, 3);
      expect(partial?.entries).toHaveLength(3);
      expect(partial?.complete).toBe(false);
      const exact = fs.listEntries(root, 5);
      expect(exact?.entries).toHaveLength(5);
      expect(exact?.complete).toBe(true);
      expect(fs.listEntries(root, 6)?.complete).toBe(true);
    });

    it("un dossier vide est complet", () => {
      const root = path.join(base, "vide");
      mkdirSync(root);
      expect(fs.listEntries(root, 10)).toEqual({ entries: [], complete: true });
    });

    it("renvoie null pour un dossier absent ou un fichier", () => {
      expect(fs.listEntries(path.join(base, "absent"), 10)).toBeNull();
      expect(fs.listEntries(path.join(base, "dir", "f.txt"), 10)).toBeNull();
    });
  });
});
