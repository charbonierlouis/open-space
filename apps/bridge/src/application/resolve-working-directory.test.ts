import { beforeEach, describe, expect, it } from "vitest";
import { InMemoryWorkspaceFileSystem } from "../testing/in-memory-workspace-file-system";
import { resolveWorkingDirectory } from "./resolve-working-directory";

let fs: InMemoryWorkspaceFileSystem;
beforeEach(() => {
  fs = new InMemoryWorkspaceFileSystem()
    .addDir("/ws/projet/sous")
    .addFile("/ws/fichier.txt")
    .addDir("/dehors")
    .addDir("/ws-evil")
    .addLink("/ws/lien-sortant", "/dehors")
    .addLink("/ws/lien-interne", "/ws/projet");
});

const denied = { ok: false, message: expect.not.stringContaining("/") };

describe("resolveWorkingDirectory", () => {
  it("accepte la racine, un sous-dossier et un lien interne (chemin réel renvoyé)", () => {
    expect(resolveWorkingDirectory(fs, "/ws", ".")).toEqual({ ok: true, path: "/ws" });
    expect(resolveWorkingDirectory(fs, "/ws", "")).toEqual({ ok: true, path: "/ws" });
    expect(resolveWorkingDirectory(fs, "/ws", "projet/sous")).toEqual({
      ok: true,
      path: "/ws/projet/sous",
    });
    expect(resolveWorkingDirectory(fs, "/ws", "lien-interne")).toEqual({
      ok: true,
      path: "/ws/projet",
    });
  });

  it("refuse hors racine, lien sortant, absolu extérieur, voisin au préfixe commun", () => {
    for (const wd of ["..", "../dehors", "lien-sortant", "/dehors", "/ws-evil", "projet/../.."]) {
      expect(resolveWorkingDirectory(fs, "/ws", wd)).toMatchObject(denied);
    }
  });

  it("refuse un fichier, un dossier inexistant et un octet nul", () => {
    for (const wd of ["fichier.txt", "absent", "projet\0x"]) {
      expect(resolveWorkingDirectory(fs, "/ws", wd)).toMatchObject(denied);
    }
  });

  it("refuse si la racine elle-même n'existe pas", () => {
    expect(resolveWorkingDirectory(fs, "/nulle-part", ".")).toMatchObject(denied);
  });
});

describe("resolveWorkingDirectory : cas limites", () => {
  it("accepte un chemin absolu sous la racine et un `..` qui y reste", () => {
    expect(resolveWorkingDirectory(fs, "/ws", "/ws/projet")).toEqual({
      ok: true,
      path: "/ws/projet",
    });
    expect(resolveWorkingDirectory(fs, "/ws", "projet/sous/../..")).toEqual({
      ok: true,
      path: "/ws",
    });
  });

  it("refuse un lien sortant suivi de `.`, un chemin profond inexistant et un octet nul caché", () => {
    for (const wd of ["lien-sortant/.", "projet/absent/profond", "projet\0/../../dehors"]) {
      expect(resolveWorkingDirectory(fs, "/ws", wd)).toMatchObject(denied);
    }
  });
});
