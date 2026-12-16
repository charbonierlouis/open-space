import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DiscoverWorkspaceSkills } from "../../application/discover-workspace-skills";
import {
  MAX_SKILL_FOLDER_DEPTH,
  MAX_SKILL_FOLDER_DIRECTORIES,
  MAX_SKILL_FOLDER_FILES,
} from "../../domain/workspace/skill-discovery";
import { NodeWorkspaceSkillReader } from "./node-workspace-skill-reader";

let tmp: string;
let root: string;
let outside: string;

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "os-skills-")));
  root = path.join(tmp, "espace");
  outside = path.join(tmp, "dehors");
  fs.mkdirSync(path.join(root, "projet"), { recursive: true });
  fs.mkdirSync(outside);
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const skillDir = (base: string, name: string) => path.join(base, ".claude", "skills", name);
function writeSkill(base: string, name: string, text = `---\nname: ${name}\n---\ncorps\n`) {
  fs.mkdirSync(skillDir(base, name), { recursive: true });
  fs.writeFileSync(path.join(skillDir(base, name), "SKILL.md"), text);
}
const discover = (cwd: string) =>
  new DiscoverWorkspaceSkills(new NodeWorkspaceSkillReader()).execute(cwd, root);
const names = (cwd: string) => discover(cwd).map((s) => s.name);

describe("NodeWorkspaceSkillReader : découverte sur un vrai disque (#209)", () => {
  it("skill à la racine : trouvée depuis un sous-dossier", () => {
    writeSkill(root, "jira-ticket-analysis");
    expect(discover(path.join(root, "projet"))).toEqual([
      { name: "jira-ticket-analysis", directory: skillDir(root, "jira-ticket-analysis") },
    ]);
  });

  it("skill placée hors de la racine : non chargée", () => {
    writeSkill(tmp, "au-dessus");
    writeSkill(outside, "voisine");
    expect(names(path.join(root, "projet"))).toEqual([]);
  });

  it("dossier de skill = lien symbolique vers l'extérieur : non chargée", () => {
    writeSkill(outside, "evasion");
    fs.mkdirSync(path.join(root, ".claude", "skills"), { recursive: true });
    fs.symlinkSync(skillDir(outside, "evasion"), skillDir(root, "evasion"));
    expect(names(root)).toEqual([]);
  });

  it("`.claude/skills` = lien symbolique vers l'extérieur : non chargé", () => {
    writeSkill(outside, "x");
    fs.mkdirSync(path.join(root, ".claude"));
    fs.symlinkSync(path.join(outside, ".claude", "skills"), path.join(root, ".claude", "skills"));
    expect(names(root)).toEqual([]);
  });

  it("SKILL.md = lien symbolique (même vers un fichier de la racine) : non chargée", () => {
    fs.writeFileSync(path.join(root, "secret.md"), "---\nname: s\n---\n");
    fs.mkdirSync(skillDir(root, "s"), { recursive: true });
    fs.symlinkSync(path.join(root, "secret.md"), path.join(skillDir(root, "s"), "SKILL.md"));
    expect(names(root)).toEqual([]);
  });

  it("lien symbolique sortant à l'intérieur du dossier de la skill : skill ignorée", () => {
    writeSkill(root, "piegee");
    fs.writeFileSync(path.join(outside, "secret.txt"), "secret");
    fs.symlinkSync(
      path.join(outside, "secret.txt"),
      path.join(skillDir(root, "piegee"), "ref.txt"),
    );
    expect(names(root)).toEqual([]);
  });

  it("dossier de skill trop volumineux (fichiers, octets) : ignorée", () => {
    writeSkill(root, "nombreuse");
    for (let i = 0; i <= MAX_SKILL_FOLDER_FILES; i += 1) {
      fs.writeFileSync(path.join(skillDir(root, "nombreuse"), `f${i}.txt`), "x");
    }
    writeSkill(root, "lourde");
    fs.writeFileSync(
      path.join(skillDir(root, "lourde"), "gros.bin"),
      Buffer.alloc(2 * 1024 * 1024 + 1),
    );
    writeSkill(root, "legere");
    expect(names(root)).toEqual(["legere"]);
  });

  it("SKILL.md de plus de 256 Kio : ignorée", () => {
    writeSkill(root, "lourde", "x".repeat(256 * 1024 + 1));
    expect(names(root)).toEqual([]);
  });

  it("`name` de l'en-tête différent du dossier : ignorée", () => {
    writeSkill(root, "dossier", "---\nname: autre\n---\n");
    expect(names(root)).toEqual([]);
  });

  it("entrée qui n'est pas un dossier, nom invalide : ignorées", () => {
    fs.mkdirSync(path.join(root, ".claude", "skills"), { recursive: true });
    fs.writeFileSync(path.join(root, ".claude", "skills", "fichier"), "x");
    writeSkill(root, "Majuscule");
    expect(names(root)).toEqual([]);
  });

  it("trop de dossiers ou profondeur excessive : ignorée (parcours borné)", () => {
    writeSkill(root, "profonde");
    const deep = Array.from({ length: MAX_SKILL_FOLDER_DEPTH + 2 }, () => "d").join("/");
    fs.mkdirSync(path.join(skillDir(root, "profonde"), deep), { recursive: true });
    writeSkill(root, "ramifiee");
    for (let i = 0; i <= MAX_SKILL_FOLDER_DIRECTORIES; i += 1) {
      fs.mkdirSync(path.join(skillDir(root, "ramifiee"), `d${i}`));
    }
    writeSkill(root, "legere");
    expect(names(root)).toEqual(["legere"]);
  });
});
