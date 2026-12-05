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

  it("refuse un fichier et un octet nul", () => {
    for (const wd of ["fichier.txt", "projet\0x"]) {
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

  it("refuse un lien sortant suivi de `.` et un octet nul caché", () => {
    for (const wd of ["lien-sortant/.", "projet\0/../../dehors"]) {
      expect(resolveWorkingDirectory(fs, "/ws", wd)).toMatchObject(denied);
    }
  });
});

describe("resolveWorkingDirectory : dossier du projet manquant (#161)", () => {
  it("crée le dossier manquant sous la racine puis l'accepte (bureau par défaut sur un poste neuf)", () => {
    expect(resolveWorkingDirectory(fs, "/ws", "open-space")).toEqual({
      ok: true,
      path: "/ws/open-space",
    });
    expect(fs.isDirectory("/ws/open-space")).toBe(true);
  });

  it("crée un chemin profond sous un dossier existant ou un lien interne", () => {
    expect(resolveWorkingDirectory(fs, "/ws", "projet/absent/profond")).toEqual({
      ok: true,
      path: "/ws/projet/absent/profond",
    });
    expect(resolveWorkingDirectory(fs, "/ws", "lien-interne/neuf")).toEqual({
      ok: true,
      path: "/ws/projet/neuf",
    });
  });

  it("ne crée rien hors racine : `..`, lien sortant, absolu extérieur, lien pendant, sous un fichier", () => {
    fs.addLink("/ws/pendant", "/dehors/absent");
    for (const wd of [
      "../neuf",
      "lien-sortant/neuf",
      "/dehors/neuf",
      "/ws-evil/neuf",
      "pendant",
      "pendant/neuf",
      "fichier.txt/neuf",
    ]) {
      expect(resolveWorkingDirectory(fs, "/ws", wd)).toMatchObject(denied);
    }
    expect(fs.created).toEqual([]);
  });
});
