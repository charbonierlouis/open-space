import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAgentChatGuard } from "../../application/guard-agent-chat-tool";
import { NodeWorkspaceFileSystem } from "./node-workspace-file-system";

let base: string;
let project: string;
/** Les liens vers des fichiers exigent un droit spécial sous Windows. */
let fileLinks = true;

beforeAll(() => {
  base = realpathSync.native(mkdtempSync(path.join(tmpdir(), "os-chat-guard-")));
  project = path.join(base, "projet");
  for (const dir of ["projet/.ssh", "projet/src", "dehors"]) {
    mkdirSync(path.join(base, dir), { recursive: true });
  }
  for (const file of ["projet/.env", "projet/.ssh/id_rsa", "projet/src/a.ts", "dehors/note.txt"]) {
    writeFileSync(path.join(base, file), "factice");
  }
  symlinkSync(path.join(project, ".ssh"), path.join(project, "lien-ssh"), "junction");
  symlinkSync(path.join(base, "dehors"), path.join(project, "lien-dehors"), "junction");
  try {
    symlinkSync(path.join(project, ".env"), path.join(project, "lien-env"), "file");
  } catch {
    fileLinks = false;
  }
});
afterAll(() => rmSync(base, { recursive: true, force: true }));

const guard = () => createAgentChatGuard(new NodeWorkspaceFileSystem(), project);
const read = (file: string) => guard().decide("Read", { file_path: file });

describe("garde d'une discussion avec un agent (lecture seule)", () => {
  it("autorise la lecture d'un fichier ordinaire, sur son chemin réel", () => {
    expect(read("src/a.ts")).toEqual({
      allowed: true,
      input: { file_path: path.join(project, "src", "a.ts") },
    });
  });

  it.each([
    ".env",
    ".ENV",
    ".env.local",
    ".env::$DATA",
    ".env.",
    "src/a.ts:flux",
    ".ssh/id_rsa",
    ".git/config",
    "lien-ssh/id_rsa",
    "lien-dehors/note.txt",
    "../dehors/note.txt",
    "~/.bashrc",
  ])("refuse de lire %s", (file) => {
    expect(read(file)).toMatchObject({ allowed: false });
  });

  it("refuse un lien symbolique vers un fichier secret", ({ skip }) => {
    skip(!fileLinks, "liens vers des fichiers indisponibles sur ce poste");
    expect(read("lien-env")).toMatchObject({ allowed: false });
  });

  it("refuse un fichier secret demandé par son nom court Windows", ({ skip }) => {
    skip(!existsSync(path.join(project, "ENV~1")), "noms courts indisponibles sur ce disque");
    expect(read("ENV~1")).toMatchObject({ allowed: false });
    expect(guard().decide("Grep", { pattern: "x", path: "ENV~1" })).toMatchObject({
      allowed: false,
    });
    expect(guard().visibleFiles(["ENV~1", ".env"])).toEqual([]);
  });

  it.each([
    "Write",
    "Edit",
    "Bash",
    "WebFetch",
    "WebSearch",
    "Task",
    "Skill",
    "LS",
    "mcp__claude_ai_Gmail__send",
  ])("refuse l'outil %s, quel que soit son argument", (tool) => {
    expect(guard().decide(tool, { file_path: "src/a.ts" })).toMatchObject({ allowed: false });
  });

  it("impose à Grep la liste des fichiers, sans coupure ni contenu", () => {
    const decision = guard().decide("Grep", {
      pattern: "clé",
      path: "src",
      glob: "*.ts",
      "-i": true,
      output_mode: "content",
      "-A": 3,
      head_limit: 1,
      offset: 2,
    });
    expect(decision).toEqual({
      allowed: true,
      input: {
        pattern: "clé",
        path: path.join(project, "src"),
        glob: "*.ts",
        "-i": true,
        output_mode: "files_with_matches",
        head_limit: 0,
      },
    });
  });

  it.each([
    ["Grep", { pattern: "x", path: ".env" }],
    ["Grep", { pattern: "x", path: "lien-ssh" }],
    ["Grep", { pattern: "x", path: ".." }],
    ["Grep", { path: "src" }],
    ["Glob", { pattern: "../**" }],
    ["Glob", { pattern: "*", path: ".ssh" }],
    ["Glob", { pattern: "*", path: 3 }],
    ["Read", {}],
    ["Read", null],
  ])("refuse %s avec %j", (tool, input) => {
    expect(guard().decide(tool, input)).toMatchObject({ allowed: false });
  });

  it("retire des résultats de recherche tout ce qui est sensible, dehors ou introuvable", () => {
    expect(
      guard().visibleFiles([
        ".env",
        path.join(".ssh", "id_rsa"),
        path.join("lien-ssh", "id_rsa"),
        path.join("lien-dehors", "note.txt"),
        path.join("src", "a.ts"),
        path.join(project, ".env"),
        "inexistant.ts",
      ]),
    ).toEqual([path.join("src", "a.ts")]);
  });
});
