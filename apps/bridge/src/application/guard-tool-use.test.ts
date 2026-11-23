import { beforeEach, describe, expect, it } from "vitest";
import { InMemoryWorkspaceFileSystem } from "../testing/in-memory-workspace-file-system";
import { guardToolUse, type ToolGuardOptions } from "./guard-tool-use";

let fs: InMemoryWorkspaceFileSystem;
const root = "/ws";
const cwd = "/ws/projet";

beforeEach(() => {
  fs = new InMemoryWorkspaceFileSystem()
    .addFile("/ws/projet/a.txt")
    .addDir("/ws/projet/.git")
    .addDir("/ws/projet/.vscode")
    .addDir("/ws/projet/sous/.husky")
    .addDir("/ws-evil")
    .addLink("/ws/projet/sortie", "/ws-evil")
    .addLink("/ws/projet/pendant", "/inexistant")
    .addLink("/ws/projet/gitlink", "/ws/projet/.git");
});

const options = (over: Partial<ToolGuardOptions> = {}): ToolGuardOptions => ({
  workspaceRoot: root,
  cwd,
  allowedTools: ["Read", "Write", "Edit", "Glob", "Grep", "LS", "Bash"],
  toolApproval: "ask_always",
  ...over,
});
const decide = (tool: string, input: unknown, over: Partial<ToolGuardOptions> = {}) =>
  guardToolUse(fs, options(over), tool, input);

describe("confinement au dossier de travail", () => {
  it("laisse passer un fichier du dossier, même inexistant", () => {
    expect(decide("Read", { file_path: "a.txt" }).decision).toBe("none");
    expect(decide("Write", { file_path: "nouveau/x.txt" }).decision).toBe("none");
    expect(decide("Read", { file_path: "/ws/projet/a.txt" }).decision).toBe("none");
  });

  it("refuse un chemin hors du dossier, absolu ou remontant", () => {
    expect(decide("Read", { file_path: "/etc/passwd" }).decision).toBe("deny");
    expect(decide("Read", { file_path: "../autre/x" }).decision).toBe("deny");
    expect(decide("Read", { file_path: "/ws-evil/x" }).decision).toBe("deny");
  });

  it("refuse même un outil non listé (refus définitif, pas ask)", () => {
    expect(decide("Read", { file_path: "/etc/passwd" }, { allowedTools: [] }).decision).toBe(
      "deny",
    );
  });

  it("refuse un lien symbolique sortant et un lien pendant", () => {
    expect(decide("Read", { file_path: "sortie/x" }).decision).toBe("deny");
    expect(decide("Write", { file_path: "pendant/x" }).decision).toBe("deny");
  });

  it("refuse ~, un chemin non textuel et un chemin absent d'un outil qui en exige un", () => {
    expect(decide("Read", { file_path: "~/.bashrc" }).decision).toBe("deny");
    expect(decide("Read", { file_path: 3 }).decision).toBe("deny");
    expect(decide("Read", {}).decision).toBe("deny");
    expect(decide("Read", "pas un objet").decision).toBe("deny");
  });

  it("accepte l'absence de chemin pour LS/Glob/Grep (dossier de travail)", () => {
    expect(decide("LS", {}).decision).toBe("none");
    expect(decide("Grep", { pattern: "x" }).decision).toBe("none");
  });

  it("refuse si le dossier de travail n'existe plus", () => {
    expect(decide("Read", { file_path: "a.txt" }, { cwd: "/ws/disparu" }).decision).toBe("deny");
  });

  it("ne confine pas un outil qui n'est pas un outil fichier", () => {
    expect(decide("Bash", { command: "cat /etc/passwd" }).decision).toBe("none");
  });
});

describe("Glob", () => {
  it("refuse un motif qui remonte ou vise un chemin absolu hors du dossier", () => {
    expect(decide("Glob", { pattern: "../**" }).decision).toBe("deny");
    expect(decide("Glob", { pattern: "{../..,x}/*" }).decision).toBe("deny");
    expect(decide("Glob", { pattern: "~/x" }).decision).toBe("deny");
    expect(decide("Glob", { pattern: "/etc/*" }).decision).toBe("deny");
  });

  it("accepte un motif relatif ou un absolu dans le dossier", () => {
    expect(decide("Glob", { pattern: "src/**/*.ts" }).decision).toBe("none");
    expect(decide("Glob", { pattern: "/ws/projet/**/*.ts" }).decision).toBe("none");
  });
});

describe(".git", () => {
  it("refuse définitivement l'écriture dans .git, liens compris", () => {
    for (const file_path of [".git/hooks/pre-commit", "gitlink/config", ".git"]) {
      const result = decide("Write", { file_path });
      expect(result).toMatchObject({ decision: "deny", reason: expect.stringContaining(".git") });
    }
  });

  it("autorise la lecture dans .git (confinée au dossier)", () => {
    expect(decide("Read", { file_path: ".git/config" }).decision).toBe("none");
  });
});

describe("fichiers auto-exécutés", () => {
  it("demande pour une écriture, même d'un outil autorisé, à toute profondeur", () => {
    expect(decide("Write", { file_path: ".vscode/tasks.json" }).decision).toBe("ask");
    expect(decide("Edit", { file_path: ".envrc" }).decision).toBe("ask");
    expect(decide("Write", { file_path: "sous/.husky/pre-commit" }).decision).toBe("ask");
  });

  it("ne demande pas pour une lecture ni pour un fichier ordinaire", () => {
    expect(decide("Read", { file_path: ".vscode/tasks.json" }).decision).toBe("none");
    expect(decide("Write", { file_path: "a.txt" }).decision).toBe("none");
  });
});

describe("politique d'approbation", () => {
  it("outil interactif refusé même autorisé", () => {
    expect(decide("AskUserQuestion", {}, { allowedTools: ["AskUserQuestion"] }).decision).toBe(
      "deny",
    );
  });

  it("outil non listé : ask ; lecture seule auto-approuvée en auto_read_only", () => {
    expect(decide("WebFetch", {}).decision).toBe("ask");
    expect(decide("Read", { file_path: "a.txt" }, { allowedTools: [] }).decision).toBe("ask");
    expect(
      decide("Read", { file_path: "a.txt" }, { allowedTools: [], toolApproval: "auto_read_only" })
        .decision,
    ).toBe("none");
  });
});
