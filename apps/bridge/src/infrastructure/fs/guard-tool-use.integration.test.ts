import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { guardToolUse, type ToolGuardOptions } from "../../application/guard-tool-use";
import { NodeWorkspaceFileSystem } from "./node-workspace-file-system";

// Le confinement sur un VRAI disque : `guardToolUse` + `NodeWorkspaceFileSystem` (liens
// symboliques réels, `realpath`, fichiers inexistants), dans un dossier temporaire hors du dépôt.
// Rejoue les tables « refusé » et les cas `.git` / fichiers auto-exécutés des tests à mémoire.

let base: string;
let root: string;
let cwd: string;
let evil: string;

beforeAll(() => {
  base = realpathSync(mkdtempSync(path.join(tmpdir(), "open-space-guard-")));
  root = path.join(base, "ws");
  cwd = path.join(root, "projet");
  evil = path.join(base, "ws-evil"); // préfixe commun avec la racine
  mkdirSync(path.join(cwd, ".git"), { recursive: true });
  mkdirSync(path.join(cwd, ".vscode"));
  mkdirSync(path.join(cwd, "sous", ".husky"), { recursive: true });
  mkdirSync(path.join(root, "autre-projet"));
  mkdirSync(evil);
  writeFileSync(path.join(cwd, "a.txt"), "a");
  symlinkSync(evil, path.join(cwd, "sortie"));
  symlinkSync(path.join(base, "inexistant"), path.join(cwd, "pendant"));
  symlinkSync(path.join(cwd, ".git"), path.join(cwd, "gitlink"));
});

afterAll(() => {
  rmSync(base, { recursive: true, force: true });
});

const fs = new NodeWorkspaceFileSystem();
const ALL = ["Read", "Write", "Edit", "MultiEdit", "NotebookEdit", "Glob", "Grep", "LS", "Bash"];
const decide = (tool: string, input: unknown) => {
  const options: ToolGuardOptions = { cwd, allowedTools: ALL, toolApproval: "ask_always" };
  return guardToolUse(fs, options, tool, expandPlaceholders(input));
};
/** `$ROOT`, `$EVIL` et `$BASE` désignent la racine, son voisin au préfixe commun et leur parent. */
function expandPlaceholders(input: unknown): unknown {
  if (typeof input !== "object" || input === null) return input;
  return JSON.parse(
    JSON.stringify(input)
      .replaceAll("$ROOT", root)
      .replaceAll("$EVIL", evil)
      .replaceAll("$BASE", base),
  );
}

describe("confinement sur un vrai disque", () => {
  it.each([
    ["Read", { file_path: "a.txt" }],
    ["Read", { file_path: "sous/dossier/../a.txt" }],
    ["Write", { file_path: "nouveau/fichier.txt" }],
    ["Write", { file_path: "$ROOT/projet/x.txt" }],
    ["Glob", { pattern: "**/*.{ts,tsx}" }],
    ["LS", { path: "$ROOT/projet" }],
  ])("%s %j : pas de décision", (tool, input) => {
    expect(decide(tool, input).decision).toBe("none");
  });

  it.each([
    ["Read", { file_path: "../../x" }],
    ["Edit", { file_path: "../autre-projet/x.txt" }],
    ["Write", { file_path: "$ROOT/x.txt" }],
    ["LS", { path: "$ROOT" }],
    ["Write", { file_path: "~/.bashrc" }],
    ["Read", { file_path: "~" }],
    ["Grep", { pattern: "x", path: "~/.ssh" }],
    ["Glob", { pattern: "~/.ssh/*" }],
    ["Glob", { pattern: "{../../..,x}/etc/*" }],
    ["Glob", { pattern: "src/{..,lib}/*" }],
    ["Glob", { pattern: "../../*" }],
    ["Glob", { pattern: "/etc/*" }],
    ["Glob", { path: "/", pattern: "*" }],
    ["Read", { file_path: "/etc/passwd" }],
    ["Write", { file_path: "../../.bashrc" }],
    ["Write", { file_path: "$EVIL/x.txt" }], // préfixe commun racine-evil
    ["Read", { file_path: "$EVIL/../../etc/passwd" }],
    ["Edit", { file_path: "sortie/x.txt" }], // lien symbolique sortant
    ["Write", { file_path: "sortie/nouveau/x.txt" }], // lien sortant + fichier absent
    ["Write", { file_path: "pendant" }], // lien pendant
    ["Write", { file_path: "pendant/x" }], // lien pendant traversé
    ["Read", { file_path: "a\0b" }],
    ["Read", {}],
    ["Read", { file_path: 42 }],
    ["MultiEdit", { file_path: "/tmp/x" }],
    ["NotebookEdit", { notebook_path: "/tmp/n.ipynb" }],
    ["Grep", { pattern: "x", path: "$EVIL" }],
    ["LS", { path: "sortie" }],
  ])("%s %j : refusé", (tool, input) => {
    expect(decide(tool, input).decision).toBe("deny");
  });
});

describe(".git sur un vrai disque", () => {
  it("refuse définitivement l'écriture dans .git, lien symbolique compris", () => {
    for (const file_path of [".git/hooks/pre-commit", "gitlink/config", ".git"]) {
      expect(decide("Write", { file_path })).toMatchObject({
        decision: "deny",
        reason: expect.stringContaining(".git"),
      });
    }
  });

  it("autorise la lecture dans .git (confinée au dossier)", () => {
    expect(decide("Read", { file_path: ".git/config" }).decision).toBe("none");
  });
});

describe("fichiers auto-exécutés sur un vrai disque", () => {
  it("demande pour une écriture, à toute profondeur", () => {
    expect(decide("Write", { file_path: ".vscode/tasks.json" }).decision).toBe("ask");
    expect(decide("Edit", { file_path: ".envrc" }).decision).toBe("ask");
    expect(decide("Write", { file_path: "sous/.husky/pre-commit" }).decision).toBe("ask");
  });

  it("ne demande pas pour une lecture ni pour un fichier ordinaire", () => {
    expect(decide("Read", { file_path: ".vscode/tasks.json" }).decision).toBe("none");
    expect(decide("Write", { file_path: "a.txt" }).decision).toBe("none");
  });
});
