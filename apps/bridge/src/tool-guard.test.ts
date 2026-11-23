import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildToolGuardHook, decideToolUse } from "./tool-guard";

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
const decide = (tool: string, input: unknown, allowedTools: string[] = ALL) =>
  decideToolUse({ workspaceRoot: root, cwd, allowedTools }, tool, expand(input)).decision;

describe("outil hors allowedTools", () => {
  it("est refusé, même sans chemin", () => {
    expect(decide("WebFetch", { url: "https://x" })).toBe("deny");
    expect(decide("Read", { file_path: "a.txt" }, [])).toBe("deny");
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
    buildToolGuardHook({ workspaceRoot: root, cwd, allowedTools: ["Read", "Bash"] })(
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
    expect(await call("Write", { file_path: "a" })).toMatchObject({
      hookSpecificOutput: { permissionDecision: "deny" },
    });
  });

  it("ne décide rien (objet vide) quand l'appel est permis, ne renvoie jamais allow", async () => {
    expect(await call("Read", { file_path: "a.txt" })).toEqual({});
    expect(await call("Bash", { command: "ls" })).toEqual({});
  });
});
