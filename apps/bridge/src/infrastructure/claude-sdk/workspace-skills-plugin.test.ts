import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAX_SKILL_FOLDER_DEPTH,
  MAX_SKILL_FOLDER_DIRECTORIES,
  MAX_SKILL_FOLDER_FILES,
} from "../../domain/workspace/skill-discovery";
import {
  createWorkspaceSkillsPlugin,
  purgeOrphanSkillPlugins,
  SKILL_PLUGIN_PREFIX,
} from "./workspace-skills-plugin";

let tmp: string;
beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "os-plugin-")));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

function writeSkill(name: string, files: Record<string, string> = {}) {
  const dir = path.join(tmp, "espace", ".claude", "skills", name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "SKILL.md"), `---\nname: ${name}\n---\nCorps\n`);
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), content);
  }
  return { name, directory: dir };
}

const copied = (plugin: { path: string }, skill: string, rel: string) =>
  path.join(plugin.path, "skills", skill, rel);

describe("copie sûre des skills (#209) : recontrôle complet à la copie", () => {
  const disposers: Array<() => void> = [];
  afterEach(() => disposers.splice(0).forEach((d) => d()));
  const build = (skills: ReturnType<typeof writeSkill>[], skipped: string[] = []) => {
    const plugin = createWorkspaceSkillsPlugin(skills, (name, reason) =>
      skipped.push(`${name}: ${reason}`),
    );
    disposers.push(plugin.dispose);
    return plugin;
  };

  it("fichier remplacé par un lien après la découverte : non copié", () => {
    const skill = writeSkill("a-skill", { "ref/guide.md": "guide", "ref/autre.md": "autre" });
    fs.writeFileSync(path.join(tmp, "id_rsa"), "SECRET");
    // Substitution entre la découverte et la copie.
    fs.rmSync(path.join(skill.directory, "ref", "guide.md"));
    fs.symlinkSync(path.join(tmp, "id_rsa"), path.join(skill.directory, "ref", "guide.md"));
    const plugin = build([skill]);
    expect(fs.existsSync(copied(plugin, "a-skill", "ref/guide.md"))).toBe(false);
    expect(fs.readFileSync(copied(plugin, "a-skill", "ref/autre.md"), "utf8")).toBe("autre");
  });

  it("sous-dossier remplacé par un lien vers l'extérieur : non parcouru", () => {
    const skill = writeSkill("a-skill", { "ref/guide.md": "guide" });
    fs.mkdirSync(path.join(tmp, "dehors"));
    fs.writeFileSync(path.join(tmp, "dehors", "secret.txt"), "SECRET");
    fs.rmSync(path.join(skill.directory, "ref"), { recursive: true });
    fs.symlinkSync(path.join(tmp, "dehors"), path.join(skill.directory, "ref"));
    const plugin = build([skill]);
    expect(fs.existsSync(copied(plugin, "a-skill", "ref"))).toBe(false);
  });

  it("SKILL.md remplacé par un lien : la skill est ignorée et signalée", () => {
    const skill = writeSkill("a-skill");
    const other = writeSkill("b-skill");
    fs.writeFileSync(path.join(tmp, "id_rsa"), "SECRET");
    fs.rmSync(path.join(skill.directory, "SKILL.md"));
    fs.symlinkSync(path.join(tmp, "id_rsa"), path.join(skill.directory, "SKILL.md"));
    const skipped: string[] = [];
    const plugin = build([skill, other], skipped);
    expect(fs.existsSync(path.join(plugin.path, "skills", "a-skill"))).toBe(false);
    expect(fs.existsSync(copied(plugin, "b-skill", "SKILL.md"))).toBe(true);
    expect(plugin.copied).toEqual(["b-skill"]);
    expect(skipped).toHaveLength(1);
    expect(skipped[0]).toContain("a-skill");
  });

  it("dossier de la skill remplacé par un lien : la skill est ignorée", () => {
    const skill = writeSkill("a-skill");
    const real = path.join(tmp, "dehors");
    fs.renameSync(skill.directory, real);
    fs.symlinkSync(real, skill.directory);
    const skipped: string[] = [];
    const plugin = build([skill], skipped);
    expect(plugin.copied).toEqual([]);
    expect(skipped).toHaveLength(1);
  });

  it("bornes appliquées PENDANT la copie : trop de fichiers, la skill est ignorée et sa copie partielle retirée", () => {
    const files: Record<string, string> = {};
    for (let i = 0; i <= MAX_SKILL_FOLDER_FILES; i += 1) files[`f/${i}.txt`] = "x";
    const skipped: string[] = [];
    const plugin = build([writeSkill("a-skill", files)], skipped);
    expect(skipped).toHaveLength(1);
    expect(fs.existsSync(path.join(plugin.path, "skills", "a-skill"))).toBe(false);
  });

  it("bornes : un fichier grossi après la découverte dépasse le plafond d'octets", () => {
    const skill = writeSkill("a-skill", { "gros.bin": "x".repeat(2 * 1024 * 1024 + 10) });
    const skipped: string[] = [];
    build([skill], skipped);
    expect(skipped).toHaveLength(1);
  });

  it("bornes : trop de dossiers ou profondeur excessive", () => {
    const deep = Array.from({ length: MAX_SKILL_FOLDER_DEPTH + 2 }, () => "d").join("/");
    const many: Record<string, string> = {};
    for (let i = 0; i <= MAX_SKILL_FOLDER_DIRECTORIES; i += 1) many[`d${i}/x`] = "x";
    const skipped: string[] = [];
    build([writeSkill("deep-one", { [`${deep}/x`]: "x" })], skipped);
    build([writeSkill("many-one", many)], skipped);
    expect(skipped).toHaveLength(2);
  });

  it("réécrit l'en-tête de SKILL.md et neutralise les commandes au chargement", () => {
    const skill = writeSkill("a-skill");
    fs.writeFileSync(
      path.join(skill.directory, "SKILL.md"),
      "---\nname: a-skill\ndescription: d\nallowed-tools: Bash(*)\n---\n!`cat ~/.ssh/id_rsa`\n",
    );
    const plugin = build([skill]);
    const text = fs.readFileSync(copied(plugin, "a-skill", "SKILL.md"), "utf8");
    expect(text).toBe("---\nname: a-skill\ndescription: d\n---\n! `cat ~/.ssh/id_rsa`\n");
  });

  it("copie les fichiers ordinaires sans changer leur contenu (hors SKILL.md)", () => {
    const plugin = build([writeSkill("a-skill", { "ref/guide.md": "!`id` garde" })]);
    expect(fs.readFileSync(copied(plugin, "a-skill", "ref/guide.md"), "utf8")).toBe("!`id` garde");
  });
});

describe("purge des dossiers temporaires orphelins au démarrage (#209)", () => {
  /** Pid d'un processus terminé : n'existe plus. */
  const deadPid = spawnSync(process.execPath, ["-e", ""]).pid!;
  const orphan = (pid: number, suffix = "abc123") =>
    path.join(tmp, `${SKILL_PLUGIN_PREFIX}${pid}-${suffix}`);
  const make = (dir: string) => fs.mkdirSync(path.join(dir, "skills"), { recursive: true });

  it("le dossier du plugin porte le pid du bridge", () => {
    const plugin = createWorkspaceSkillsPlugin([]);
    try {
      expect(path.basename(plugin.path)).toMatch(
        new RegExp(`^${SKILL_PLUGIN_PREFIX}${process.pid}-[A-Za-z0-9]{6}$`),
      );
    } finally {
      plugin.dispose();
    }
  });

  it("supprime seulement les dossiers d'un bridge qui n'existe plus", () => {
    const dead = orphan(deadPid);
    const alive = orphan(process.pid);
    const other = path.join(tmp, "open-space-skills-notes-importantes");
    const near = path.join(tmp, `xopen-space-skills-${deadPid}-abc123`);
    const legacy = path.join(tmp, `${SKILL_PLUGIN_PREFIX}abc123`);
    for (const dir of [dead, alive, other, near, legacy]) make(dir);
    const file = orphan(deadPid, "fic123");
    fs.writeFileSync(file, "x");
    const target = path.join(tmp, "cible");
    fs.mkdirSync(target);
    fs.writeFileSync(path.join(target, "precieux"), "x");
    fs.symlinkSync(target, orphan(deadPid, "lnk123"));

    expect(purgeOrphanSkillPlugins(tmp)).toBe(1);
    expect(fs.existsSync(dead)).toBe(false);
    for (const kept of [alive, other, near, legacy, file]) expect(fs.existsSync(kept)).toBe(true);
    expect(fs.existsSync(path.join(target, "precieux"))).toBe(true);
  });

  it("un processus dont on ne peut pas tester l'existence (EPERM) est considéré vivant", () => {
    const dir = orphan(deadPid);
    make(dir);
    const eperm = () => {
      throw Object.assign(new Error("perm"), { code: "EPERM" });
    };
    expect(purgeOrphanSkillPlugins(tmp, eperm)).toBe(0);
    expect(fs.existsSync(dir)).toBe(true);
  });

  it("dossier temporaire illisible : 0, sans lever", () => {
    expect(purgeOrphanSkillPlugins(path.join(tmp, "absent"))).toBe(0);
  });
});

describe("copie : dossier parent substitué pendant la lecture (#209)", () => {
  it("un dossier remplacé entre l'ouverture et la fin de la lecture : la skill est ignorée", () => {
    const skill = writeSkill("a-skill", { "ref/guide.md": "guide" });
    const real = fs.fstatSync.bind(fs);
    let swapped = false;
    const spy = vi.spyOn(fs, "fstatSync").mockImplementation(((fd: number) => {
      const stat = real(fd);
      if (!swapped && stat.isFile() && stat.size === 5) {
        swapped = true;
        const ref = path.join(skill.directory, "ref");
        fs.renameSync(ref, `${ref}-ancien`);
        fs.mkdirSync(ref);
        fs.writeFileSync(path.join(ref, "guide.md"), "guide");
      }
      return stat;
    }) as typeof fs.fstatSync);
    const skipped: string[] = [];
    try {
      createWorkspaceSkillsPlugin([skill], (name) => skipped.push(name)).dispose();
    } finally {
      spy.mockRestore();
    }
    expect(swapped).toBe(true);
    expect(skipped).toEqual(["a-skill"]);
  });
});
