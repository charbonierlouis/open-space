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
});
