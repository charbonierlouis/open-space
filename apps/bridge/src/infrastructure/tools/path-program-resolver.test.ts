import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PathProgramResolver } from "./path-program-resolver";

let root: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "os-path-")));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function exe(dir: string, name: string, mode = 0o755): string {
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  writeFileSync(file, "#!/bin/sh\n");
  chmodSync(file, mode);
  return file;
}

describe("PathProgramResolver", () => {
  it("résout un nom nu en chemin absolu, première entrée du PATH gagnante", () => {
    const first = exe(path.join(root, "a"), "outil");
    exe(path.join(root, "b"), "outil");
    const resolver = new PathProgramResolver(
      [path.join(root, "a"), path.join(root, "b")].join(path.delimiter),
    );
    expect(resolver.resolve("outil")).toBe(first);
  });

  it("introuvable : null", () => {
    expect(new PathProgramResolver(root).resolve("absent")).toBeNull();
  });

  it("ignore les entrées relatives et vides du PATH (jamais le dossier courant)", () => {
    const cwd = process.cwd();
    // Un exécutable dans le dossier courant ne doit jamais être trouvé via « . » ou une entrée vide.
    const local = exe(path.join(root, "projet"), "piege");
    process.chdir(path.dirname(local));
    try {
      const resolver = new PathProgramResolver([".", "", "bin", "./"].join(path.delimiter));
      expect(resolver.resolve("piege")).toBeNull();
    } finally {
      process.chdir(cwd);
    }
  });

  it("ignore un fichier non exécutable et un dossier du même nom", () => {
    exe(path.join(root, "a"), "outil", 0o644);
    mkdirSync(path.join(root, "a", "dossier"));
    const resolver = new PathProgramResolver(path.join(root, "a"));
    expect(resolver.resolve("outil")).toBeNull();
    expect(resolver.resolve("dossier")).toBeNull();
  });

  it.each(["../x", "a/b", "/bin/sh", "", "-x", "a b"])("refuse le nom non nu %j", (name) => {
    exe(path.join(root, "a"), "x");
    expect(new PathProgramResolver(path.join(root, "a")).resolve(name)).toBeNull();
  });
});

describe("PathProgramResolver.isExecutableFile", () => {
  it("vrai pour un fichier exécutable absolu, faux pour un absent, un dossier ou un chemin relatif", () => {
    const file = exe(path.join(root, "bin"), "outil");
    const resolver = new PathProgramResolver("");
    expect(resolver.isExecutableFile(file)).toBe(true);
    expect(resolver.isExecutableFile(path.join(root, "bin", "absent"))).toBe(false);
    expect(resolver.isExecutableFile(path.join(root, "bin"))).toBe(false);
    expect(resolver.isExecutableFile("bin/outil")).toBe(false);
  });
});
