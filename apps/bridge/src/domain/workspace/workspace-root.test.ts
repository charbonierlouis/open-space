import { describe, expect, it } from "vitest";
import { assertWorkspaceRootAllowed } from "./workspace-root";

describe("assertWorkspaceRootAllowed", () => {
  it("accepte un sous-dossier du dossier personnel ou un dossier sans lien avec lui", () => {
    expect(() => assertWorkspaceRootAllowed("/home/u/OpenSpace", "/home/u")).not.toThrow();
    expect(() => assertWorkspaceRootAllowed("/srv/ws", "/home/u")).not.toThrow();
  });

  it("refuse la racine du système de fichiers", () => {
    expect(() => assertWorkspaceRootAllowed("/", "/home/u")).toThrow(/racine du système/);
  });

  it("refuse une racine de lecteur avec le séparateur Windows", () => {
    expect(() => assertWorkspaceRootAllowed("C:\\", "C:\\Users\\u", "\\")).toThrow(
      /racine du système/,
    );
  });

  it("refuse le dossier personnel lui-même", () => {
    expect(() => assertWorkspaceRootAllowed("/home/u", "/home/u/")).toThrow(/dossier personnel/);
  });

  it("refuse un ancêtre du dossier personnel", () => {
    expect(() => assertWorkspaceRootAllowed("/home", "/home/u")).toThrow(/ancêtre/);
  });

  it("préfixe les messages par la variable d'environnement", () => {
    expect(() => assertWorkspaceRootAllowed("/", "/home/u")).toThrow(/OPEN_SPACE_WORKSPACE_ROOT/);
  });

  it("sous Windows (séparateur \\), compare sans tenir compte de la casse", () => {
    expect(() => assertWorkspaceRootAllowed("c:\\users\\U", "C:\\Users\\u", "\\")).toThrow(
      /dossier personnel/,
    );
    expect(() => assertWorkspaceRootAllowed("C:\\USERS", "C:\\Users\\u", "\\")).toThrow(/ancêtre/);
    expect(() => assertWorkspaceRootAllowed("c:\\", "C:\\Users\\u", "\\")).toThrow(
      /racine du système/,
    );
  });

  it("sous POSIX, la casse compte", () => {
    expect(() => assertWorkspaceRootAllowed("/home/U", "/home/u")).not.toThrow();
  });
});
