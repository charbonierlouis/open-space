import { describe, expect, it } from "vitest";
import {
  MAX_SKILL_FILE_BYTES,
  MAX_SKILL_FOLDER_BYTES,
  MAX_SKILL_FOLDER_FILES,
  judgeSkillFolder,
  skillFrontmatterName,
  skillSearchDirectories,
  type SkillFolderFacts,
} from "./skill-discovery";

describe("skillSearchDirectories : du dossier de la tâche à la racine incluse (#209)", () => {
  it("remonte du dossier de la tâche jusqu'à la racine incluse, le plus proche d'abord", () => {
    expect(skillSearchDirectories("/ws/a/b", "/ws")).toEqual(["/ws/a/b", "/ws/a", "/ws"]);
  });

  it("tâche à la racine : la racine seule", () => {
    expect(skillSearchDirectories("/ws", "/ws")).toEqual(["/ws"]);
  });

  it("jamais au-delà de la racine", () => {
    expect(skillSearchDirectories("/ws/a", "/ws")).not.toContain("/");
  });

  it("dossier de la tâche hors de la racine (ou frère au préfixe commun) : rien", () => {
    expect(skillSearchDirectories("/autre/a", "/ws")).toEqual([]);
    expect(skillSearchDirectories("/ws-evil/a", "/ws")).toEqual([]);
  });

  it("racine du disque : chemins bien formés", () => {
    expect(skillSearchDirectories("/a", "/")).toEqual(["/a", "/"]);
  });
});

describe("skillFrontmatterName : champ `name` de l'en-tête de SKILL.md", () => {
  it("lit le nom, avec ou sans guillemets", () => {
    expect(skillFrontmatterName("---\nname: jira\ndescription: x\n---\ncorps")).toBe("jira");
    expect(skillFrontmatterName('---\nname: "jira"\n---\n')).toBe("jira");
    expect(skillFrontmatterName("---\r\nname: 'jira'\r\n---\r\n")).toBe("jira");
  });

  it("sans en-tête ou sans nom : undefined", () => {
    expect(skillFrontmatterName("# titre\nname: jira")).toBeUndefined();
    expect(skillFrontmatterName("---\ndescription: x\n---\n")).toBeUndefined();
    expect(skillFrontmatterName("")).toBeUndefined();
  });

  it("ignore un `name:` du corps, après l'en-tête", () => {
    expect(skillFrontmatterName("---\ndescription: x\n---\nname: jira\n")).toBeUndefined();
  });
});

const good = (over: Partial<SkillFolderFacts> = {}): SkillFolderFacts => ({
  realPath: "/ws/.claude/skills/jira",
  skillFile: "regular",
  skillFileBytes: 100,
  skillText: "---\nname: jira\n---\n",
  folder: { files: 1, bytes: 100, escapes: false },
  ...over,
});

describe("judgeSkillFolder : une skill est valide ou ignorée (#209)", () => {
  const judge = (name: string, facts: SkillFolderFacts) => judgeSkillFolder(name, facts, "/ws");

  it("skill valide : nom et dossier réel", () => {
    expect(judge("jira", good())).toEqual({
      ok: true,
      skill: { name: "jira", directory: "/ws/.claude/skills/jira" },
    });
  });

  it("SKILL.md sans en-tête `name` : acceptée (le nom du dossier fait foi)", () => {
    expect(judge("jira", good({ skillText: "# Jira" })).ok).toBe(true);
  });

  it("nom de dossier invalide : ignorée", () => {
    for (const name of ["Jira", "a b", "..", "a/b", "x:y", "", "-a", "a".repeat(65)]) {
      expect(judge(name, good())).toMatchObject({ ok: false, reason: "invalid_name" });
    }
  });

  it("SKILL.md absent, lien ou non ordinaire : ignorée", () => {
    expect(judge("jira", good({ skillFile: "missing" }))).toMatchObject({ ok: false });
    expect(judge("jira", good({ skillFile: "other" }))).toMatchObject({
      ok: false,
      reason: "not_regular_file",
    });
  });

  it("dossier réel hors de la racine ou illisible : ignorée", () => {
    expect(judge("jira", good({ realPath: "/ailleurs/jira" }))).toMatchObject({
      ok: false,
      reason: "outside_root",
    });
    expect(judge("jira", good({ realPath: "/ws-evil/jira" }))).toMatchObject({
      ok: false,
      reason: "outside_root",
    });
    expect(judge("jira", good({ realPath: null }))).toMatchObject({ ok: false });
  });

  it("élément du dossier qui sort de la racine (lien symbolique) : ignorée", () => {
    expect(judge("jira", good({ folder: { files: 1, bytes: 1, escapes: true } }))).toMatchObject({
      ok: false,
      reason: "outside_root",
    });
  });

  it("bornes : SKILL.md ≤ 256 Kio, dossier ≤ 2 Mio et 100 fichiers", () => {
    expect(MAX_SKILL_FILE_BYTES).toBe(256 * 1024);
    expect(MAX_SKILL_FOLDER_BYTES).toBe(2 * 1024 * 1024);
    expect(MAX_SKILL_FOLDER_FILES).toBe(100);
    expect(judge("jira", good({ skillFileBytes: MAX_SKILL_FILE_BYTES })).ok).toBe(true);
    expect(judge("jira", good({ skillFileBytes: MAX_SKILL_FILE_BYTES + 1 }))).toMatchObject({
      ok: false,
      reason: "too_large",
    });
    expect(
      judge("jira", good({ folder: { files: 100, bytes: MAX_SKILL_FOLDER_BYTES, escapes: false } }))
        .ok,
    ).toBe(true);
    expect(judge("jira", good({ folder: { files: 101, bytes: 1, escapes: false } }))).toMatchObject(
      { ok: false, reason: "too_large" },
    );
    expect(
      judge(
        "jira",
        good({ folder: { files: 1, bytes: MAX_SKILL_FOLDER_BYTES + 1, escapes: false } }),
      ),
    ).toMatchObject({ ok: false, reason: "too_large" });
  });

  it("`name` de l'en-tête différent du dossier : ignorée", () => {
    expect(judge("jira", good({ skillText: "---\nname: autre\n---\n" }))).toMatchObject({
      ok: false,
      reason: "name_mismatch",
    });
  });
});
