import { describe, expect, it } from "vitest";
import { FakeWorkspaceSkillReader } from "../testing/fake-workspace-skill-reader";
import { MAX_DISCOVERED_SKILLS } from "../domain/workspace/skill-discovery";
import { DiscoverWorkspaceSkills } from "./discover-workspace-skills";

const names = (skills: readonly { name: string }[]) => skills.map((s) => s.name);

function setup() {
  const reader = new FakeWorkspaceSkillReader().addDir("/ws/a/b");
  const discover = (cwd = "/ws/a/b", root = "/ws") =>
    new DiscoverWorkspaceSkills(reader).execute(cwd, root);
  return { reader, discover };
}

describe("DiscoverWorkspaceSkills (#209)", () => {
  it("skill à la racine : disponible pour une tâche dans la racine ou dans un sous-dossier", () => {
    const { reader, discover } = setup();
    reader.addSkill("/ws", "jira-ticket-analysis");
    expect(discover("/ws")).toEqual([
      { name: "jira-ticket-analysis", directory: "/ws/.claude/skills/jira-ticket-analysis" },
    ]);
    expect(names(discover("/ws/a/b"))).toEqual(["jira-ticket-analysis"]);
  });

  it("remonte du dossier de la tâche à la racine incluse : toutes les skills rencontrées", () => {
    const { reader, discover } = setup();
    reader.addSkill("/ws/a/b", "proche").addSkill("/ws/a", "milieu").addSkill("/ws", "racine");
    expect(names(discover()).sort()).toEqual(["milieu", "proche", "racine"]);
  });

  it("jamais au-delà de la racine : une skill d'un parent de la racine n'est pas chargée", () => {
    const { reader, discover } = setup();
    reader.addSkill("/", "hors-racine").addSkill("/ws", "racine");
    expect(names(discover())).toEqual(["racine"]);
    expect(reader.inspected.every((p) => p.startsWith("/ws"))).toBe(true);
  });

  it("une skill d'un dossier voisin (frère) de la tâche n'est pas chargée", () => {
    const { reader, discover } = setup();
    reader.addDir("/ws/a/c").addSkill("/ws/a/c", "voisine");
    expect(discover()).toEqual([]);
  });

  it("doublon : la skill la plus proche du dossier de la tâche l'emporte", () => {
    const { reader, discover } = setup();
    reader.addSkill("/ws", "jira").addSkill("/ws/a/b", "jira");
    expect(discover()).toEqual([{ name: "jira", directory: "/ws/a/b/.claude/skills/jira" }]);
  });

  it("une skill proche invalide laisse la place à celle de la racine", () => {
    const { reader, discover } = setup();
    reader
      .addSkill("/ws", "jira")
      .addSkill("/ws/a/b", "jira", { skillText: "---\nname: autre\n---\n" });
    expect(discover()).toEqual([{ name: "jira", directory: "/ws/.claude/skills/jira" }]);
  });

  it("dossier de tâche qui est un lien sortant de la racine : rien", () => {
    const { reader, discover } = setup();
    reader.addDir("/dehors").addSkill("/dehors", "x").link("/ws/lien", "/dehors");
    expect(discover("/ws/lien")).toEqual([]);
  });

  it("`.claude/skills` qui est un lien sortant de la racine : ignoré", () => {
    const { reader, discover } = setup();
    reader
      .addSkill("/dehors", "x")
      .addDir("/ws/.claude")
      .link("/ws/.claude/skills", "/dehors/.claude/skills");
    expect(discover("/ws")).toEqual([]);
  });

  it("skill dont le dossier réel sort de la racine (lien symbolique) : non chargée", () => {
    const { reader, discover } = setup();
    reader.addSkill("/ws", "evasion", { realPath: "/dehors/evasion" });
    reader.addSkill("/ws", "sure");
    expect(names(discover("/ws"))).toEqual(["sure"]);
  });

  it("nom de dossier invalide, SKILL.md absent : ignorées", () => {
    const { reader, discover } = setup();
    reader
      .addSkill("/ws", "Mauvais Nom")
      .addSkill("/ws", "sans-fichier", { skillFile: "missing" })
      .addSkill("/ws", "bonne");
    expect(names(discover("/ws"))).toEqual(["bonne"]);
  });

  it("racine ou dossier de tâche introuvable : aucune skill", () => {
    const { discover } = setup();
    expect(discover("/ws/nulle-part")).toEqual([]);
    expect(discover("/ws/a/b", "/racine-inconnue")).toEqual([]);
  });

  it(`au plus ${MAX_DISCOVERED_SKILLS} skills`, () => {
    const { reader, discover } = setup();
    for (let i = 0; i < MAX_DISCOVERED_SKILLS + 5; i += 1) reader.addSkill("/ws", `s${i}`);
    expect(discover("/ws")).toHaveLength(MAX_DISCOVERED_SKILLS);
  });
});
