import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NodeWorkspaceFileSystem } from "./node-workspace-file-system";

let base: string;
const fs = new NodeWorkspaceFileSystem();
beforeEach(() => {
  base = realpathSync(mkdtempSync(path.join(tmpdir(), "os-nodefs-read-")));
  mkdirSync(path.join(base, "dir"));
  writeFileSync(path.join(base, "f.txt"), "bonjour");
  writeFileSync(path.join(base, "vide.txt"), "");
  symlinkSync(path.join(base, "f.txt"), path.join(base, "lien.txt"));
  symlinkSync(path.join(base, "absent"), path.join(base, "pendant"));
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

describe("NodeWorkspaceFileSystem.stat", () => {
  it("décrit un fichier (taille en octets), un dossier et un lien (suivi)", () => {
    expect(fs.stat(path.join(base, "f.txt"))).toEqual({ kind: "file", size: 7 });
    expect(fs.stat(path.join(base, "vide.txt"))).toEqual({ kind: "file", size: 0 });
    expect(fs.stat(path.join(base, "dir"))?.kind).toBe("directory");
    expect(fs.stat(path.join(base, "lien.txt"))).toEqual({ kind: "file", size: 7 });
  });

  it("renvoie null pour un chemin absent, pendant ou contenant un octet nul", () => {
    expect(fs.stat(path.join(base, "absent"))).toBeNull();
    expect(fs.stat(path.join(base, "pendant"))).toBeNull();
    expect(fs.stat(`${base}/a\0b`)).toBeNull();
  });
});

describe("NodeWorkspaceFileSystem.readFile", () => {
  it("lit le contenu d'un fichier régulier, y compris vide", () => {
    const read = fs.readFile(path.join(base, "f.txt"), 100);
    expect(read.ok && read.bytes.toString()).toBe("bonjour");
    const empty = fs.readFile(path.join(base, "vide.txt"), 100);
    expect(empty.ok && empty.bytes.length).toBe(0);
  });

  it("accepte la taille limite exacte, refuse au-delà avec la taille", () => {
    expect(fs.readFile(path.join(base, "f.txt"), 7).ok).toBe(true);
    expect(fs.readFile(path.join(base, "f.txt"), 6)).toEqual({
      ok: false,
      reason: "too_large",
      size: 7,
    });
  });

  it("absent : not_found ; dossier : not_a_file", () => {
    expect(fs.readFile(path.join(base, "absent"), 100)).toEqual({ ok: false, reason: "not_found" });
    expect(fs.readFile(path.join(base, "dir"), 100)).toEqual({ ok: false, reason: "not_a_file" });
  });

  it("ne suit pas un lien final (le chemin doit être réel)", () => {
    expect(fs.readFile(path.join(base, "lien.txt"), 100)).toEqual({
      ok: false,
      reason: "unreadable",
    });
  });

  it("un tube nommé n'est jamais ouvert (lecture bloquante) : not_a_file", () => {
    const fifo = path.join(base, "tube");
    try {
      execFileSync("mkfifo", [fifo]);
    } catch {
      return; // plateforme sans mkfifo
    }
    expect(fs.readFile(fifo, 100)).toEqual({ ok: false, reason: "not_a_file" });
  });

  it("octet nul dans le chemin : not_found", () => {
    expect(fs.readFile(`${base}/a\0b`, 100)).toEqual({ ok: false, reason: "not_found" });
  });
});

describe("NodeWorkspaceFileSystem.readFile — dossier parent remplacé (TOCTOU, #124)", () => {
  it("refuse la lecture si un dossier intermédiaire devient un lien après la résolution", () => {
    const outside = path.join(base, "dehors");
    mkdirSync(path.join(base, "sub"));
    mkdirSync(outside);
    writeFileSync(path.join(base, "sub", "f.txt"), "dedans");
    writeFileSync(path.join(outside, "f.txt"), "dehors");
    const racy = new NodeWorkspaceFileSystem({
      beforeRead: () => {
        rmSync(path.join(base, "sub"), { recursive: true });
        symlinkSync(outside, path.join(base, "sub"));
      },
    });
    const result = racy.readFile(path.join(base, "sub", "f.txt"), 100);
    expect(result).toEqual({ ok: false, reason: "unreadable" });
  });

  it("lit normalement sans remplacement", () => {
    mkdirSync(path.join(base, "sub"));
    writeFileSync(path.join(base, "sub", "f.txt"), "dedans");
    const read = new NodeWorkspaceFileSystem({ beforeRead: () => {} }).readFile(
      path.join(base, "sub", "f.txt"),
      100,
    );
    expect(read.ok && read.bytes.toString()).toBe("dedans");
  });
});
