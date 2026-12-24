import path from "node:path";
import { describe, expect, it } from "vitest";
import { InMemoryWorkspaceFileSystem } from "../testing/in-memory-workspace-file-system";
import { createAgentChatGuard } from "./guard-agent-chat-tool";

// La garde découpe les chemins selon le poste : le double, en POSIX, est adapté à ses frontières.
const toPosix = (p: string) => p.replaceAll(path.sep, "/");
const toNative = (p: string | null) => (p === null ? null : path.normalize(p));

/**
 * Noms abrégés de Windows : un second nom désigne le même fichier et `realPath` le garde tel
 * quel ; seul `canonicalPath` rend le nom écrit sur le disque.
 */
const disk = new InMemoryWorkspaceFileSystem()
  .addFile("/p/.env")
  .addFile("/p/src/a.ts")
  .addFile("/p/ENV~1")
  .addFile("/p/abrege")
  .addFile("/p/SECRET~1.TXT");
const longNames = new Map([
  ["/p/ENV~1", "/p/.env"],
  ["/p/abrege", "/p/.env"],
  ["/p/SECRET~1.TXT", "/p/notes-longues.txt"],
]);
const fs = Object.assign(new InMemoryWorkspaceFileSystem(), {
  realPath: (p: string) => toNative(disk.realPath(toPosix(p))),
  resolveTarget: (cwd: string, target: string) =>
    toNative(disk.resolveTarget(toPosix(cwd), toPosix(target))),
  canonicalPath: (p: string) => {
    const real = disk.realPath(toPosix(p));
    return toNative(real === null ? null : (longNames.get(real) ?? real));
  },
});
const guard = createAgentChatGuard(fs, "/p");

describe("garde d'une discussion : noms abrégés", () => {
  it("laisse lire un fichier ordinaire", () => {
    expect(guard.decide("Read", { file_path: "src/a.ts" })).toMatchObject({ allowed: true });
  });

  it.each(["ENV~1", "abrege"])("juge le nom long du fichier demandé par %s", (file) => {
    expect(guard.decide("Read", { file_path: file })).toMatchObject({ allowed: false });
    expect(guard.decide("Grep", { pattern: "x", path: file })).toMatchObject({ allowed: false });
  });

  it("refuse un nom de la forme abrégée, même s'il désigne un fichier ordinaire", () => {
    expect(guard.decide("Read", { file_path: "SECRET~1.TXT" })).toMatchObject({ allowed: false });
  });

  it("retire des résultats de recherche les noms abrégés d'un secret", () => {
    expect(guard.visibleFiles(["ENV~1", "abrege", ".env", "src/a.ts"])).toEqual(["src/a.ts"]);
  });
});
