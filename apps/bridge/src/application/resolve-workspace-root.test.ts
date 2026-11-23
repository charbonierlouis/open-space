import { describe, expect, it } from "vitest";
import { InMemoryWorkspaceFileSystem } from "../testing/in-memory-workspace-file-system";
import { resolveWorkspaceRoot } from "./resolve-workspace-root";

describe("resolveWorkspaceRoot", () => {
  it("crée la racine si besoin et renvoie son chemin réel", () => {
    const fs = new InMemoryWorkspaceFileSystem().addDir("/home/u").addDir("/srv/vrai");
    fs.addLink("/home/u/lien", "/srv/vrai");
    expect(resolveWorkspaceRoot(fs, "/home/u/lien", "/home/u")).toBe("/srv/vrai");
    expect(fs.created).toEqual(["/home/u/lien"]);
  });

  it("revérifie les interdits sur le chemin réel (lien vers le dossier personnel)", () => {
    const fs = new InMemoryWorkspaceFileSystem().addDir("/home/u");
    fs.addLink("/srv/piege", "/home/u");
    expect(() => resolveWorkspaceRoot(fs, "/srv/piege", "/home/u")).toThrow(/dossier personnel/);
  });

  it("lève une erreur si le chemin réel de la racine ou du dossier personnel est introuvable", () => {
    const fs = new InMemoryWorkspaceFileSystem().addDir("/home/u");
    fs.addLink("/pendant", "/absent");
    expect(() => resolveWorkspaceRoot(fs, "/pendant", "/home/u")).toThrow(/introuvable/);
    expect(() => resolveWorkspaceRoot(fs, "/ws", "/home/absent")).toThrow(/introuvable/);
  });
});
