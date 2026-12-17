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

  it("demande pour toute écriture sous `.claude` (skills, réglages), même d'un outil autorisé (#209)", () => {
    expect(decide("Write", { file_path: ".claude/skills/deploy/SKILL.md" }).decision).toBe("ask");
    expect(decide("Edit", { file_path: "sous/.claude/settings.json" }).decision).toBe("ask");
    expect(decide("Read", { file_path: ".claude/skills/deploy/SKILL.md" }).decision).toBe("none");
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

// Tables de décisions (portées de l'ancien tool-guard.test.ts, qui passait par le vrai disque).
describe("table des chemins des outils fichiers", () => {
  const ALL = ["Read", "Write", "Edit", "MultiEdit", "NotebookEdit", "Glob", "Grep", "LS", "Bash"];
  /** `$ROOT` et `$EVIL` désignent la racine et son voisin au préfixe commun. */
  const expand = (input: unknown): unknown =>
    typeof input === "object" && input !== null
      ? JSON.parse(JSON.stringify(input).replaceAll("$ROOT", root).replaceAll("$EVIL", "/ws-evil"))
      : input;
  const table = (tool: string, input: unknown, over: Partial<ToolGuardOptions> = {}) =>
    decide(tool, expand(input), { allowedTools: ALL, ...over }).decision;

  it.each([
    ["Read", { file_path: "a.txt" }],
    ["Read", { file_path: "sous/dossier/../a.txt" }],
    ["Write", { file_path: "nouveau/fichier.txt" }], // inexistant, dans le dossier
    ["Write", { file_path: "$ROOT/projet/x.txt" }], // absolu, dans le dossier de travail
    ["NotebookEdit", { notebook_path: "n.ipynb" }],
    ["Glob", { pattern: "**/*.ts" }], // path absent = dossier de travail
    ["Grep", { pattern: "x", path: "." }],
    ["LS", { path: "$ROOT/projet" }],
    ["Glob", { pattern: "**/*.{ts,tsx}" }], // accolades sans remontée
  ])("%s %j : pas de décision", (tool, input) => {
    expect(table(tool, input)).toBe("none");
  });

  it.each([
    ["Read", { file_path: "../../x" }],
    // Confinement au dossier de la tâche : un autre bureau de la même racine est refusé.
    ["Edit", { file_path: "../autre-projet/x.txt" }],
    ["Write", { file_path: "$ROOT/x.txt" }],
    ["LS", { path: "$ROOT" }],
    // `~` est développé en dossier personnel par Claude Code.
    ["Write", { file_path: "~/.bashrc" }],
    ["Read", { file_path: "~" }],
    ["Grep", { pattern: "x", path: "~/.ssh" }],
    ["Glob", { pattern: "~/.ssh/*" }],
    // Remontée cachée dans une alternative entre accolades.
    ["Glob", { pattern: "{../../..,x}/etc/*" }],
    ["Glob", { pattern: "src/{..,lib}/*" }],
    ["Read", { file_path: "/etc/passwd" }],
    ["Write", { file_path: "../../.bashrc" }],
    ["Write", { file_path: "$EVIL/x.txt" }], // préfixe commun racine-evil
    ["Read", { file_path: "$EVIL/../../etc/passwd" }],
    ["Edit", { file_path: "sortie/x.txt" }], // lien symbolique sortant
    ["Write", { file_path: "sortie/nouveau/x.txt" }], // lien sortant + fichier absent
    ["Write", { file_path: "pendant" }], // lien pendant
    ["Read", { file_path: "a\0b" }],
    ["Read", {}], // chemin obligatoire absent
    ["Read", { file_path: 42 }],
    ["MultiEdit", { file_path: "/tmp/x" }],
    ["NotebookEdit", { notebook_path: "/tmp/n.ipynb" }],
    ["Glob", { path: "/", pattern: "*" }],
    ["Glob", { pattern: "/etc/*" }],
    ["Glob", { pattern: "../../*" }],
    ["Grep", { pattern: "x", path: "$EVIL" }],
    ["LS", { path: "sortie" }],
  ])("%s %j : refusé", (tool, input) => {
    expect(table(tool, input)).toBe("deny");
  });

  it("une entrée non objet est traitée comme vide", () => {
    expect(table("Glob", null)).toBe("none");
    expect(table("Read", "texte")).toBe("deny");
  });
});

describe("table : outils hors allowedTools et interactifs", () => {
  it("un outil non listé est soumis à l'utilisateur, le confinement l'emporte sur ask", () => {
    expect(decide("WebFetch", { url: "https://x" }, { allowedTools: [] }).decision).toBe("ask");
    expect(decide("Bash", { command: "ls" }, { allowedTools: [] }).decision).toBe("ask");
    expect(decide("Write", { file_path: "~/.bashrc" }, { allowedTools: [] }).decision).toBe("deny");
    expect(decide("Glob", { pattern: "../../*" }, { allowedTools: [] }).decision).toBe("deny");
  });

  it("auto_read_only : lecture seule auto-approuvée, écriture et web non", () => {
    const over = { allowedTools: [], toolApproval: "auto_read_only" } as const;
    expect(decide("Grep", { pattern: "x" }, over).decision).toBe("none");
    expect(decide("Write", { file_path: "a.txt" }, over).decision).toBe("ask");
    expect(decide("WebFetch", { url: "https://x" }, over).decision).toBe("ask");
    expect(decide("Read", { file_path: "a.txt" }, { allowedTools: [] }).decision).toBe("ask");
  });

  it.each(["AskUserQuestion", "EnterPlanMode", "ExitPlanMode"])(
    "%s : refus définitif, même autorisé ou en lecture seule automatique",
    (tool) => {
      expect(decide(tool, {}, { allowedTools: [] }).decision).toBe("deny");
      expect(decide(tool, {}, { allowedTools: [tool] }).decision).toBe("deny");
      expect(
        decide(tool, {}, { allowedTools: [tool], toolApproval: "auto_read_only" }).decision,
      ).toBe("deny");
    },
  );
});

describe("table : fichiers qui exécutent du code chez l'utilisateur", () => {
  beforeEach(() => {
    // Lien symbolique interne vers .git/hooks : ne doit pas permettre de contourner le refus.
    fs.addDir("/ws/projet/.git/hooks").addLink("/ws/projet/raccourci", "/ws/projet/.git/hooks");
  });

  it.each([
    ["Write", { file_path: ".git/hooks/pre-commit" }],
    ["Edit", { file_path: ".git/config" }],
    ["Write", { file_path: "raccourci/post-checkout" }],
    ["Write", { file_path: "/ws/projet/.git/hooks/x" }],
    ["MultiEdit", { file_path: "sous/.git/config" }], // sous-dépôt
  ])("%s %j : écriture dans .git refusée, même autorisée", (tool, input) => {
    expect(decide(tool, input, { allowedTools: [tool] }).decision).toBe("deny");
  });

  it.each([
    ["Write", { file_path: ".envrc" }],
    ["Write", { file_path: ".vscode/tasks.json" }],
    ["Edit", { file_path: "app/.husky/pre-commit" }],
    ["Write", { file_path: ".devcontainer/devcontainer.json" }],
    ["Write", { file_path: ".idea/workspace.xml" }],
  ])("%s %j : toujours soumis à l'utilisateur, même auto-approuvé", (tool, input) => {
    expect(decide(tool, input).decision).toBe("ask");
    expect(decide(tool, input, { toolApproval: "auto_read_only" }).decision).toBe("ask");
  });

  it("un fichier ordinaire reste auto-approuvé ; lire un fichier de configuration aussi", () => {
    expect(decide("Write", { file_path: "src/index.ts" }).decision).toBe("none");
    expect(decide("Read", { file_path: ".vscode/settings.json" }).decision).toBe("none");
  });
});
