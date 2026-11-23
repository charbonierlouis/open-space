import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ToolApprovalPolicy } from "@open-space/shared";
import { autoApprovedTools, buildToolGuardHook, decideToolUse } from "./tool-guard";

let base: string;
let root: string;
let cwd: string;
let outside: string;

beforeEach(() => {
  base = realpathSync(mkdtempSync(path.join(tmpdir(), "os-guard-")));
  root = path.join(base, "racine");
  outside = path.join(base, "racine-evil");
  cwd = path.join(root, "projet");
  mkdirSync(cwd, { recursive: true });
  mkdirSync(outside);
  writeFileSync(path.join(cwd, "a.txt"), "x");
  symlinkSync(outside, path.join(cwd, "sortie"));
  symlinkSync(path.join(base, "inexistant"), path.join(cwd, "pendant"));
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

const ALL = ["Read", "Write", "Edit", "MultiEdit", "NotebookEdit", "Glob", "Grep", "LS", "Bash"];
/** `$ROOT` et `$EVIL` sont remplacés à l'exécution (les dossiers temporaires n'existent pas à la collecte). */
const expand = (input: unknown): unknown =>
  typeof input === "object" && input !== null
    ? JSON.parse(JSON.stringify(input).replaceAll("$ROOT", root).replaceAll("$EVIL", outside))
    : input;
const decide = (
  tool: string,
  input: unknown,
  allowedTools: string[] = ALL,
  toolApproval: ToolApprovalPolicy = "ask_always",
) =>
  decideToolUse({ workspaceRoot: root, cwd, allowedTools, toolApproval }, tool, expand(input))
    .decision;

describe("outil hors allowedTools", () => {
  it("est soumis à l'utilisateur (ask), jamais auto-approuvé", () => {
    expect(decide("WebFetch", { url: "https://x" })).toBe("ask");
    expect(decide("Bash", { command: "ls" }, [])).toBe("ask");
    expect(decide("Read", { file_path: "a.txt" }, [])).toBe("ask");
  });

  it("le confinement s'applique même à un outil non listé (refus définitif, pas ask)", () => {
    expect(decide("Read", { file_path: "/etc/passwd" }, [])).toBe("deny");
    expect(decide("Write", { file_path: "~/.bashrc" }, [], "auto_read_only")).toBe("deny");
    expect(decide("Glob", { pattern: "../../*" }, [])).toBe("deny");
  });

  it("auto_read_only auto-approuve la lecture seule dans le dossier, ask_always non", () => {
    expect(decide("Read", { file_path: "a.txt" }, [], "auto_read_only")).toBe("none");
    expect(decide("Grep", { pattern: "x" }, [], "auto_read_only")).toBe("none");
    expect(decide("Read", { file_path: "a.txt" }, [], "ask_always")).toBe("ask");
    expect(decide("Write", { file_path: "a.txt" }, [], "auto_read_only")).toBe("ask");
    expect(decide("WebFetch", { url: "https://x" }, [], "auto_read_only")).toBe("ask");
  });

  it("outils interactifs : refus définitif (pas d'interface)", () => {
    for (const tool of ["AskUserQuestion", "EnterPlanMode", "ExitPlanMode"]) {
      expect(decide(tool, {}, [])).toBe("deny");
      // Refus même si l'outil figure dans allowedTools ou en lecture seule automatique.
      expect(decide(tool, {}, [tool])).toBe("deny");
      expect(decide(tool, {}, [tool], "auto_read_only")).toBe("deny");
    }
  });

  it("autoApprovedTools : union sans doublon", () => {
    expect(autoApprovedTools(["Bash", "Read"], "ask_always")).toEqual(["Bash", "Read"]);
    expect(autoApprovedTools(["Bash", "Read"], "auto_read_only")).toEqual([
      "Bash",
      "Read",
      "Glob",
      "Grep",
      "LS",
    ]);
  });
});

describe("chemins des outils fichiers", () => {
  it.each([
    ["Read", { file_path: "a.txt" }],
    ["Read", { file_path: "sous/dossier/../a.txt" }],
    ["Write", { file_path: "nouveau/fichier.txt" }], // inexistant, dans la racine
    ["Write", { file_path: "$ROOT/projet/x.txt" }], // absolu, dans le cwd
    ["NotebookEdit", { notebook_path: "n.ipynb" }],
    ["Glob", { pattern: "**/*.ts" }], // path absent = cwd
    ["Grep", { pattern: "x", path: "." }],
    ["LS", { path: "$ROOT/projet" }],
    ["Glob", { pattern: "**/*.{ts,tsx}" }], // accolades sans remontée
  ])("%s %j : pas de décision", (tool, input) => {
    expect(decide(tool, input)).toBe("none");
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
    expect(decide(tool, input)).toBe("deny");
  });

  it("une entrée non objet est traitée comme vide", () => {
    expect(decide("Glob", null)).toBe("none");
    expect(decide("Read", "texte")).toBe("deny");
  });
});

describe("outil autorisé non lié aux fichiers", () => {
  it("Bash : aucune décision (allowedTools auto-approuve)", () => {
    expect(decide("Bash", { command: "cat /etc/passwd" })).toBe("none");
  });
});

describe("hook PreToolUse", () => {
  const call = (tool: string, input: unknown) =>
    buildToolGuardHook({
      workspaceRoot: root,
      cwd,
      allowedTools: ["Read", "Bash"],
      toolApproval: "ask_always",
    })(
      {
        hook_event_name: "PreToolUse",
        tool_name: tool,
        tool_input: input,
        tool_use_id: "u",
      } as never,
      "u",
      { signal: new AbortController().signal },
    );

  it("renvoie le format deny du SDK", async () => {
    expect(await call("Read", { file_path: "/etc/passwd" })).toEqual({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: expect.any(String),
      },
    });
    expect(await call("Write", { file_path: "../a" })).toMatchObject({
      hookSpecificOutput: { permissionDecision: "deny" },
    });
  });

  it("renvoie ask (jamais allow) pour un outil à soumettre à l'utilisateur", async () => {
    expect(await call("Write", { file_path: "a" })).toEqual({
      hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask" },
    });
  });

  it("ne décide rien (objet vide) quand l'appel est permis, ne renvoie jamais allow", async () => {
    expect(await call("Read", { file_path: "a.txt" })).toEqual({});
    expect(await call("Bash", { command: "ls" })).toEqual({});
  });
});

describe("fichiers qui exécutent du code chez l'utilisateur", () => {
  beforeEach(() => {
    mkdirSync(path.join(cwd, ".git", "hooks"), { recursive: true });
    // Lien symbolique interne vers .git/hooks : ne doit pas permettre de contourner le refus.
    symlinkSync(path.join(cwd, ".git", "hooks"), path.join(cwd, "raccourci"));
  });

  it.each([
    ["Write", { file_path: ".git/hooks/pre-commit" }],
    ["Edit", { file_path: ".git/config" }],
    ["Write", { file_path: "raccourci/post-checkout" }],
    ["Write", { file_path: "$ROOT/projet/.git/hooks/x" }],
    ["MultiEdit", { file_path: "sous/.git/config" }], // sous-dépôt
  ])("%s %j : écriture dans .git refusée, même autorisée", (tool, input) => {
    expect(decide(tool, input)).toBe("deny");
  });

  it("la lecture de .git reste possible", () => {
    expect(decide("Read", { file_path: ".git/config" })).toBe("none");
  });

  it.each([
    ["Write", { file_path: ".envrc" }],
    ["Write", { file_path: ".vscode/tasks.json" }],
    ["Edit", { file_path: "app/.husky/pre-commit" }],
    ["Write", { file_path: ".devcontainer/devcontainer.json" }],
    ["Write", { file_path: ".idea/workspace.xml" }],
  ])("%s %j : toujours soumis à l'utilisateur, même auto-approuvé", (tool, input) => {
    expect(decide(tool, input)).toBe("ask");
    expect(decide(tool, input, ALL, "auto_read_only")).toBe("ask");
  });

  it("un fichier ordinaire reste auto-approuvé", () => {
    expect(decide("Write", { file_path: "src/index.ts" })).toBe("none");
    expect(decide("Read", { file_path: ".vscode/settings.json" })).toBe("none");
  });
});
