import { describe, expect, it } from "vitest";
import { FakeLogger } from "../testing/fake-logger";
import { InMemoryWorkspaceFileSystem } from "../testing/in-memory-workspace-file-system";
import { MAX_SCANNED_ENTRIES } from "../domain/workspace/project-listing";
import { ListProjects } from "./list-projects";
import type { WorkspaceFileSystem } from "./ports/workspace-file-system";

function setup(fs: InMemoryWorkspaceFileSystem, root = "/ws") {
  const logger = new FakeLogger();
  return { logger, listProjects: new ListProjects(fs, root, logger) };
}

describe("ListProjects", () => {
  it("liste les sous-dossiers directs de la racine, triés, sans fichiers ni dossiers cachés", () => {
    const fs = new InMemoryWorkspaceFileSystem()
      .addDir("/ws/beta")
      .addDir("/ws/Alpha")
      .addDir("/ws/.cache")
      .addFile("/ws/notes.txt")
      .addDir("/ws/alpha/profond");
    expect(setup(fs).listProjects.execute()).toEqual({
      names: ["Alpha", "alpha", "beta"],
      truncated: false,
    });
  });

  it("garde un lien vers un dossier de la racine, écarte les liens externes et pendants", () => {
    const fs = new InMemoryWorkspaceFileSystem()
      .addDir("/ws/vrai")
      .addDir("/ailleurs/secret")
      .addLink("/ws/raccourci", "/ws/vrai")
      .addLink("/ws/dehors", "/ailleurs/secret")
      .addLink("/ws/pendant", "/ws/absent")
      .addLink("/ws/racine", "/ws");
    expect(setup(fs).listProjects.execute().names).toEqual(["raccourci", "vrai"]);
  });

  it("racine absente : liste vide, cause notée dans le terminal, rien n'est créé", () => {
    const fs = new InMemoryWorkspaceFileSystem();
    const { listProjects, logger } = setup(fs, "/absente");
    expect(listProjects.execute()).toEqual({ names: [], truncated: false });
    expect(logger.infos.join("\n")).toContain("/absente");
    expect(fs.created).toEqual([]);
  });

  it("racine illisible : liste vide, cause notée", () => {
    const fs = new InMemoryWorkspaceFileSystem().addFile("/ws");
    const { listProjects, logger } = setup(fs);
    expect(listProjects.execute()).toEqual({ names: [], truncated: false });
    expect(logger.infos).toHaveLength(1);
  });

  it("lit au plus MAX_SCANNED_ENTRIES entrées et résout la racine réelle", () => {
    const calls: Array<[string, number]> = [];
    const base = new InMemoryWorkspaceFileSystem().addDir("/reel/p").addLink("/ws", "/reel");
    const fs: WorkspaceFileSystem = {
      realPath: (p) => base.realPath(p),
      canonicalPath: (p) => base.canonicalPath(p),
      resolveTarget: (c, t) => base.resolveTarget(c, t),
      isDirectory: (p) => base.isDirectory(p),
      ensureDirectory: (p) => base.ensureDirectory(p),
      stat: (p) => base.stat(p),
      readFile: (p, max) => base.readFile(p, max),
      listEntries: (p, limit) => {
        calls.push([p, limit]);
        return base.listEntries(p, limit);
      },
      resolveLink: (d, n) => base.resolveLink(d, n),
    };
    const result = new ListProjects(fs, "/ws", new FakeLogger()).execute();
    expect(calls).toEqual([["/reel", MAX_SCANNED_ENTRIES]]);
    expect(result.names).toEqual(["p"]);
  });

  it("signale la troncature d'une lecture incomplète", () => {
    const fs = new InMemoryWorkspaceFileSystem();
    for (let i = 0; i < MAX_SCANNED_ENTRIES + 1; i++) fs.addFile(`/ws/f${i}`);
    expect(setup(fs).listProjects.execute()).toEqual({ names: [], truncated: true });
  });

  it("ne résout jamais un lien dont le nom est exclu (caché, contrôle, trop long, antislash)", () => {
    const base = new InMemoryWorkspaceFileSystem()
      .addDir("/ws/vrai")
      .addLink("/ws/ok", "/ws/vrai")
      .addLink("/ws/.cache", "/ws/vrai")
      .addLink("/ws/ctl\u0001", "/ws/vrai")
      .addLink("/ws/" + "x".repeat(300), "/ws/vrai")
      .addLink("/ws/ a", "/ws/vrai");
    const resolved: string[] = [];
    const fs: WorkspaceFileSystem = {
      realPath: (p) => base.realPath(p),
      canonicalPath: (p) => base.canonicalPath(p),
      resolveTarget: (c, t) => base.resolveTarget(c, t),
      isDirectory: (p) => base.isDirectory(p),
      ensureDirectory: (p) => base.ensureDirectory(p),
      stat: (p) => base.stat(p),
      readFile: (p, max) => base.readFile(p, max),
      listEntries: (p, limit) => base.listEntries(p, limit),
      resolveLink: (directory, name) => {
        resolved.push(name);
        return base.resolveLink(directory, name);
      },
    };
    const result = new ListProjects(fs, "/ws", new FakeLogger()).execute();
    expect(resolved).toEqual(["ok"]);
    expect(result.names).toEqual(["ok", "vrai"]);
  });
});
