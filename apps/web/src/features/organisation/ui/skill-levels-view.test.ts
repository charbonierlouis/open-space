import { describe, expect, it } from "vitest";
import { agentFixture } from "../../../testing/organisation-fixtures";
import { permissionChange } from "./connector-levels-view";
import {
  focusAfterSkillRemoval,
  isSkillsDirty,
  nextAnnouncement,
  skillRemovedMessage,
  rebaseSkillLevels,
  skillChoiceOptions,
  skillLevelsToSave,
  skillRows,
  withSkillLevel,
  withoutSkill,
} from "./skill-levels-view";

describe("skill-levels-view : les skills réglées d'un agent (#209)", () => {
  it("propose Jamais / Vous demande avant / Automatique", () => {
    expect(skillChoiceOptions().map((o) => [o.value, o.label])).toEqual([
      ["never", "Jamais"],
      ["ask", "Vous demande avant"],
      ["auto", "Automatique"],
    ]);
  });

  it("une ligne par skill réglée, triée par nom ; aucun réglage : aucune ligne", () => {
    expect(skillRows({ "b-skill": "never", "a-skill": "auto" })).toEqual([
      { name: "a-skill", level: "auto" },
      { name: "b-skill", level: "never" },
    ]);
    expect(skillRows({})).toEqual([]);
  });

  it("règle une skill sans toucher les autres, et la retire", () => {
    const draft = { alpha: "auto", beta: "never" } as const;
    expect(withSkillLevel(draft, "beta", "ask")).toEqual({ alpha: "auto", beta: "ask" });
    expect(withoutSkill(draft, "alpha")).toEqual({ beta: "never" });
    expect(draft).toEqual({ alpha: "auto", beta: "never" });
  });

  it("modifié seulement si un niveau diffère (retrait compris)", () => {
    expect(isSkillsDirty(undefined, {})).toBe(false);
    expect(isSkillsDirty({ a: "auto" }, { a: "auto" })).toBe(false);
    expect(isSkillsDirty({ a: "auto" }, { a: "ask" })).toBe(true);
    expect(isSkillsDirty({ a: "auto" }, {})).toBe(true);
  });

  it("enregistre les niveaux valides du brouillon", () => {
    expect(skillLevelsToSave({ a: "auto", "Pas Valide": "ask" })).toEqual({ a: "auto" });
  });

  it("relecture : une skill non touchée prend la valeur relue, une touchée garde la saisie", () => {
    const base = { a: "auto", b: "never" } as const;
    const draft = { a: "auto", b: "ask" } as const;
    const fresh = { a: "never", b: "auto", c: "auto" } as const;
    expect(rebaseSkillLevels(base, draft, fresh)).toEqual({ a: "never", b: "ask", c: "auto" });
  });

  it("permissionChange : le retrait d'une skill part dans skillLevels, sans levels ni connectorLevels", () => {
    const agent = agentFixture({ skillLevels: { "jira-ticket-analysis": "auto" } });
    expect(permissionChange(agent, {} as never, {}, [], [], {})).toEqual({ skillLevels: {} });
    expect(
      permissionChange(agent, {} as never, {}, [], [], { "jira-ticket-analysis": "auto" }),
    ).toBeNull();
  });

  it("retrait : le focus passe sur la ligne suivante, sinon la précédente, sinon l'enregistrement", () => {
    const rows = [{ name: "a" }, { name: "b" }, { name: "c" }] as never;
    expect(focusAfterSkillRemoval(rows, "a")).toEqual({ kind: "remove-button", name: "b" });
    expect(focusAfterSkillRemoval(rows, "b")).toEqual({ kind: "remove-button", name: "c" });
    expect(focusAfterSkillRemoval(rows, "c")).toEqual({ kind: "remove-button", name: "b" });
    expect(focusAfterSkillRemoval([{ name: "a" }] as never, "a")).toEqual({ kind: "save" });
    expect(focusAfterSkillRemoval([] as never, "a")).toEqual({ kind: "save" });
  });

  it("retrait : message annoncé", () => {
    expect(skillRemovedMessage("jira")).toBe("Réglage de la skill jira retiré");
  });

  it("annonce : un même texte répété reçoit un numéro différent (réannoncé)", () => {
    const first = nextAnnouncement(null, "Réglage retiré");
    const second = nextAnnouncement(first, "Réglage retiré");
    expect(first).toEqual({ message: "Réglage retiré", count: 1 });
    expect(second).toEqual({ message: "Réglage retiré", count: 2 });
  });
});
